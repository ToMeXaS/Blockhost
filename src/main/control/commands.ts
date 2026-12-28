import { z } from 'zod'
import { confirmStopEnabled, type ServerView } from '../../shared/types'
import { AppError } from '../errors'
import { commandSchema } from '../schemas'
import type { ServerService } from '../servers/service'

const POLL_MS = 250
/** How long an answer waits for a server to start or stop. The server itself goes on after it. */
const WAIT_MS = 10 * 60_000

const serverSchema = z.string().min(1).max(200)
const forceSchema = z.boolean().optional()

const requestSchema = z.discriminatedUnion('command', [
  z.strictObject({ command: z.literal('status') }),
  z.strictObject({ command: z.literal('start'), server: serverSchema }),
  z.strictObject({ command: z.literal('stop'), server: serverSchema, force: forceSchema }),
  z.strictObject({ command: z.literal('restart'), server: serverSchema, force: forceSchema }),
  z.strictObject({ command: z.literal('send'), server: serverSchema, text: commandSchema })
])

export interface ControlCommandsDeps {
  servers: Pick<ServerService, 'list' | 'start' | 'stop' | 'restart' | 'sendCommand'>
  /** Names of the players on a server. */
  online: (id: string) => Promise<string[]>
  /** Adds a line to the server's console. */
  log: (id: string, line: string) => void
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

/** What other programs on this PC may ask of the servers that allow it. */
export class ControlCommands {
  constructor(private readonly deps: ControlCommandsDeps) {}

  /** Does what was asked and returns a line for the person or program that asked. */
  async run(input: unknown): Promise<string> {
    const request = requestSchema.parse(input)
    if (request.command === 'status') return this.status()

    const { servers } = this.deps
    const { id, name } = this.find(request.server)
    switch (request.command) {
      case 'send':
        servers.sendCommand(id, request.text)
        return `Sent to ${name}`
      case 'start':
        this.note(id, 'start')
        await servers.start(id)
        return this.waitForRunning(id)
      case 'restart':
        await this.checkPlayers(id, 'restart', request.force)
        this.note(id, 'restart')
        await servers.restart(id)
        return this.waitForRunning(id)
      case 'stop':
        await this.checkPlayers(id, 'stop', request.force)
        this.note(id, 'stop')
        servers.stop(id)
        await this.settle(id)
        return `${name} has stopped`
    }
  }

  private allowed(): ServerView[] {
    return this.deps.servers.list().filter((s) => s.allowControl === true)
  }

  private async status(): Promise<string> {
    const servers = this.allowed()
    if (!servers.length) {
      throw new AppError(
        'NOT_ALLOWED',
        'No server allows this. Turn on “Let programs control it” in a server’s settings.'
      )
    }
    return (await Promise.all(servers.map((s) => this.describe(s)))).join('\n')
  }

  private async describe(server: ServerView): Promise<string> {
    if (server.status !== 'running') return `${server.name}: ${server.status}`
    const minutes = Math.floor((this.now() - (server.runningSince ?? this.now())) / 60_000)
    const online = await this.deps.online(server.id)
    return `${server.name}: running for ${minutes} min, port ${server.port}, ${players(online)}`
  }

  /** A server that doesn't allow it gets the same answer as one that doesn't exist. */
  private find(wanted: string): ServerView {
    const name = wanted.toLowerCase()
    const server = this.allowed().find((s) => s.id === wanted || s.name.toLowerCase() === name)
    if (server) return server
    throw new AppError(
      'NOT_ALLOWED',
      `There is no server “${wanted}” that allows this. Turn on “Let programs control it” in its settings.`
    )
  }

  /** The window asks before it disconnects players, so this does too. */
  private async checkPlayers(id: string, action: string, force = false): Promise<void> {
    if (force || !confirmStopEnabled(this.view(id))) return
    const online = await this.deps.online(id)
    if (!online.length) return
    throw new AppError('PLAYERS_ONLINE', `${players(online)}. Add --force to ${action} anyway.`)
  }

  private note(id: string, action: string): void {
    this.deps.log(id, `[Blockhost] A program on this PC asked for a ${action}.`)
  }

  private async waitForRunning(id: string): Promise<string> {
    const start = this.now()
    const { name, status } = await this.settle(id)
    if (status !== 'running') {
      throw new AppError('NOT_RUNNING', `${name} did not start. Look at its console.`)
    }
    return `${name} is running (took ${Math.round((this.now() - start) / 1000)} s)`
  }

  /** Waits until the server is no longer on its way up or down. */
  private async settle(id: string): Promise<ServerView> {
    const end = this.now() + WAIT_MS
    for (;;) {
      const server = this.view(id)
      if (server.status !== 'starting' && server.status !== 'stopping') return server
      if (this.now() >= end) {
        throw new AppError('STILL_WAITING', `${server.name} is still ${server.status}.`)
      }
      await (this.deps.sleep ?? sleep)(POLL_MS)
    }
  }

  private view(id: string): ServerView {
    const server = this.deps.servers.list().find((s) => s.id === id)
    if (!server) throw new AppError('NOT_FOUND', 'This server was deleted')
    return server
  }

  private now(): number {
    return (this.deps.now ?? Date.now)()
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function players(names: string[]): string {
  if (!names.length) return 'nobody online'
  return `${names.length} ${names.length === 1 ? 'player' : 'players'} online: ${names.join(', ')}`
}

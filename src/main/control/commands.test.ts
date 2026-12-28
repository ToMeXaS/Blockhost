import { describe, expect, it, vi } from 'vitest'
import type { ServerStatus, ServerView } from '../../shared/types'
import { ControlCommands } from './commands'

const server = (over: Partial<ServerView>): ServerView => ({
  id: 'a',
  name: 'Paper 26.4.1',
  type: 'paper',
  mcVersion: '26.4.1',
  dir: 'C:/servers/a',
  ramMb: 4096,
  port: 25566,
  jvmArgs: [],
  installState: 'ready',
  createdAt: '2026-12-28T10:20:00.000Z',
  status: 'stopped',
  allowControl: true,
  ...over
})

/** `after` is what the server goes through once it was told to start, stop or restart. */
function setup(over: Partial<ServerView> = {}, after: ServerStatus[] = [], online: string[] = []) {
  const list = [server(over), server({ id: 'b', name: 'Private', allowControl: undefined })]
  const next = (): void => {
    const status = after.shift()
    if (status) list[0].status = status
  }
  const servers = {
    list: () => list,
    start: vi.fn(async () => next()),
    stop: vi.fn(() => next()),
    restart: vi.fn(async () => next()),
    sendCommand: vi.fn()
  }
  const log = vi.fn()
  let now = 1_000_000
  const commands = new ControlCommands({
    servers,
    online: async () => online,
    log,
    now: () => now,
    sleep: async (ms) => {
      now += ms
      next()
    }
  })
  return { commands, servers, log }
}

describe('ControlCommands', () => {
  it('lists only the servers that allow it, with who is online', async () => {
    const { commands } = setup(
      { status: 'running', runningSince: 1_000_000 - 125_000 },
      [],
      ['ToMeXaS', 'Alex']
    )
    expect(await commands.run({ command: 'status' })).toBe(
      'Paper 26.4.1: running for 2 min, port 25566, 2 players online: ToMeXaS, Alex'
    )
  })

  it('says so when no server allows it', async () => {
    const { commands } = setup({ allowControl: false })
    await expect(commands.run({ command: 'status' })).rejects.toMatchObject({ code: 'NOT_ALLOWED' })
  })

  it.each(['Private', 'b', 'Nothing'])(
    'treats %s like a server that is not there',
    async (name) => {
      const { commands, servers } = setup()
      await expect(commands.run({ command: 'restart', server: name })).rejects.toMatchObject({
        code: 'NOT_ALLOWED'
      })
      expect(servers.restart).not.toHaveBeenCalled()
    }
  )

  it('finds a server by name in any case, or by id', async () => {
    const { commands, servers } = setup({ status: 'running' })
    await commands.run({ command: 'send', server: 'paper 26.4.1', text: 'say hi' })
    await commands.run({ command: 'send', server: 'a', text: 'say hi' })
    expect(servers.sendCommand.mock.calls).toEqual([
      ['a', 'say hi'],
      ['a', 'say hi']
    ])
  })

  it('answers a restart once the server is running, and notes it in the console', async () => {
    const { commands, servers, log } = setup({ status: 'running' }, [
      'starting',
      'starting',
      'starting',
      'running'
    ])
    const answer = await commands.run({ command: 'restart', server: 'Paper 26.4.1' })
    expect(answer).toMatch(/^Paper 26\.4\.1 is running \(took \d+ s\)$/)
    expect(servers.restart).toHaveBeenCalledWith('a')
    expect(log).toHaveBeenCalledWith('a', '[Blockhost] A program on this PC asked for a restart.')
  })

  it('reports a server that did not come up', async () => {
    const { commands } = setup({ status: 'stopped' }, ['starting', 'crashed'])
    await expect(commands.run({ command: 'start', server: 'a' })).rejects.toMatchObject({
      code: 'NOT_RUNNING'
    })
  })

  it('answers a stop once the server is down', async () => {
    const { commands } = setup({ status: 'running' }, ['stopping', 'stopping', 'stopped'])
    expect(await commands.run({ command: 'stop', server: 'a' })).toBe('Paper 26.4.1 has stopped')
  })

  it.each(['stop', 'restart'] as const)('names the players before a %s', async (command) => {
    const { commands, servers } = setup({ status: 'running' }, [], ['ToMeXaS'])
    await expect(commands.run({ command, server: 'a' })).rejects.toMatchObject({
      code: 'PLAYERS_ONLINE',
      message: `1 player online: ToMeXaS. Add --force to ${command} anyway.`
    })
    expect(servers[command]).not.toHaveBeenCalled()
  })

  it('goes ahead with --force, or when the server never asks', async () => {
    const forced = setup({ status: 'running' }, ['running'], ['ToMeXaS'])
    await forced.commands.run({ command: 'restart', server: 'a', force: true })
    expect(forced.servers.restart).toHaveBeenCalled()
    const silent = setup({ status: 'running', confirmStop: false }, ['running'], ['ToMeXaS'])
    await silent.commands.run({ command: 'restart', server: 'a' })
    expect(silent.servers.restart).toHaveBeenCalled()
  })

  it('gives up waiting after 10 minutes', async () => {
    const { commands } = setup({ status: 'stopped' }, Array(5000).fill('starting'))
    await expect(commands.run({ command: 'start', server: 'a' })).rejects.toMatchObject({
      code: 'STILL_WAITING'
    })
  })

  it.each([
    {},
    { command: 'kill', server: 'a' },
    { command: 'send', server: 'a' },
    { command: 'send', server: 'a', text: 'say a\nstop' },
    { command: 'restart' },
    { command: 'status', extra: 1 }
  ])('refuses %j', async (request) => {
    const { commands, servers } = setup({ status: 'running' })
    await expect(commands.run(request)).rejects.toThrow()
    expect(servers.sendCommand).not.toHaveBeenCalled()
  })
})

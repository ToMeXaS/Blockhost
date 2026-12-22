import { watch } from 'node:fs'
import type {
  OnlinePlayers,
  PlayersChangedEvent,
  ServerLogEvent,
  ServerStatusEvent
} from '../../shared/types'
import { AppError } from '../errors'
import type { ProcessManager } from '../servers/process'
import type { ServerStore } from '../servers/store'
import { compareMcVersions } from '../util/mcVersion'
import { readOpNames } from './files'
import { dimensionCommand, isDimensionReply, isListReply, PlayerTracker } from './tracker'

export type WatchFn = (
  dir: string,
  onChange: (filename: string | null) => void
) => { close(): void }

export const defaultWatch: WatchFn = (dir, onChange) => {
  const watcher = watch(dir, (_event, filename) => onChange(filename ? String(filename) : null))
  watcher.on('error', () => {})
  return watcher
}

/** The dashboard marks operators, so a changed ops.json is worth a refresh. */
const WATCHED_FILE = 'ops.json'
const LIST_RESYNC_THROTTLE_MS = 30_000
const DIMENSION_RESYNC_THROTTLE_MS = 10_000
/** `data get entity` arrived in 1.13. */
const DATA_COMMAND_SINCE = '1.13'

export interface PlayerServiceDeps {
  store: Pick<ServerStore, 'get'>
  processes: Pick<ProcessManager, 'status' | 'sendCommand' | 'sendQuietCommand'>
  watch: WatchFn
  emit: (event: PlayersChangedEvent) => void
  now?: () => Date
  debounceMs?: number
}

/** Who is online on each running server, and kicking them. */
export class PlayerService {
  private readonly deps: PlayerServiceDeps
  private readonly tracker: PlayerTracker
  private readonly watchers = new Map<string, { close(): void }>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly lastListSentAt = new Map<string, number>()
  private readonly lastDimensionsSentAt = new Map<string, number>()

  constructor(deps: PlayerServiceDeps) {
    this.deps = deps
    this.tracker = new PlayerTracker(
      (serverId) => this.deps.emit({ serverId }),
      () => (this.deps.now?.() ?? new Date()).getTime()
    )
  }

  /** Names of the players on a server right now, from what its log has said so far. */
  online(serverId: string): string[] {
    return this.tracker.online(serverId)
  }

  async getPlayers(serverId: string): Promise<OnlinePlayers> {
    const { dir } = this.deps.store.get(serverId)
    if (this.deps.processes.status(serverId) === 'running') {
      this.maybeResyncList(serverId)
      this.maybeResyncDimensions(serverId)
    }
    const ops = await readOpNames(dir)
    const running = this.deps.processes.status(serverId) === 'running'
    return {
      online: running ? this.tracker.online(serverId) : [],
      onlineSince: running ? this.tracker.onlineSince(serverId) : {},
      dimensions: running ? this.tracker.dimensions(serverId) : {},
      ops
    }
  }

  async kick(serverId: string, name: string): Promise<OnlinePlayers> {
    if (this.deps.processes.status(serverId) !== 'running') {
      throw new AppError(
        'SERVER_NOT_RUNNING',
        'Players can only be kicked while the server is running'
      )
    }
    this.deps.processes.sendCommand(serverId, `kick ${name}`)
    // The leave line normally updates the list; also resync in case a plugin hides it.
    this.scheduleChanged(serverId)
    return this.getPlayers(serverId)
  }

  onStatus(event: ServerStatusEvent): void {
    const { serverId, status } = event
    if (status === 'starting' || status === 'running') this.startWatching(serverId)
    if (status === 'stopped' || status === 'crashed') {
      this.stopWatching(serverId)
      this.tracker.reset(serverId)
      this.lastListSentAt.delete(serverId)
      this.lastDimensionsSentAt.delete(serverId)
    }
  }

  onLog(event: ServerLogEvent): void {
    this.tracker.handleLines(event.serverId, event.lines)
  }

  /** Replies to our own quiet `list` and dimension commands, hidden from the console. */
  onQuietLine(serverId: string, line: string): void {
    this.tracker.handleLines(serverId, [line])
    this.tracker.handleDimensionReply(serverId, line)
  }

  /**
   * Nobody is online right after `Done (…)!`, so resyncing then never helps,
   * and some plugins (e.g. EssentialsX) suppress the join/leave log lines the
   * tracker otherwise relies on. Resync instead whenever someone looks,
   * throttled so repeated refreshes don't spam the console.
   */
  private maybeResyncList(serverId: string): void {
    const now = (this.deps.now?.() ?? new Date()).getTime()
    const last = this.lastListSentAt.get(serverId) ?? 0
    if (now - last < LIST_RESYNC_THROTTLE_MS) return
    this.lastListSentAt.set(serverId, now)
    try {
      this.deps.processes.sendQuietCommand(serverId, 'list', isListReply)
    } catch {
      // The server exited between the status check and now; nothing to resync.
    }
  }

  /**
   * Players change dimension through portals without any log line, so ask the
   * server where everyone is whenever someone looks, throttled. The replies are
   * hidden from the console and arrive through {@link onQuietLine}.
   */
  private maybeResyncDimensions(serverId: string): void {
    const { mcVersion } = this.deps.store.get(serverId)
    if (!mcVersion || compareMcVersions(mcVersion, DATA_COMMAND_SINCE) < 0) return
    const now = (this.deps.now?.() ?? new Date()).getTime()
    const last = this.lastDimensionsSentAt.get(serverId) ?? 0
    if (now - last < DIMENSION_RESYNC_THROTTLE_MS) return
    this.lastDimensionsSentAt.set(serverId, now)
    try {
      for (const name of this.tracker.online(serverId)) {
        this.deps.processes.sendQuietCommand(serverId, dimensionCommand(name), isDimensionReply)
      }
    } catch {
      // The server exited between the status check and now.
    }
  }

  private startWatching(serverId: string): void {
    if (this.watchers.has(serverId)) return
    try {
      const watcher = this.deps.watch(this.deps.store.get(serverId).dir, (filename) => {
        if (filename === null || filename === WATCHED_FILE) this.scheduleChanged(serverId)
      })
      this.watchers.set(serverId, watcher)
    } catch {
      // The folder may be missing; the card still works, just without live operator updates.
    }
  }

  private stopWatching(serverId: string): void {
    this.watchers.get(serverId)?.close()
    this.watchers.delete(serverId)
    clearTimeout(this.timers.get(serverId))
    this.timers.delete(serverId)
  }

  private scheduleChanged(serverId: string): void {
    clearTimeout(this.timers.get(serverId))
    this.timers.set(
      serverId,
      setTimeout(() => {
        this.timers.delete(serverId)
        this.deps.emit({ serverId })
      }, this.deps.debounceMs ?? 500)
    )
  }
}

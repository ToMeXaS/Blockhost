import type { AutoRestartEvent, ServerStatus, ServerStatusEvent } from '../../shared/types'

export const AUTO_RESTART_DELAY_MS = 5_000
export const AUTO_RESTART_WINDOW_MS = 10 * 60_000
export const AUTO_RESTART_MAX = 3

export interface CrashWatcherDeps {
  /** Record exists and has auto-restart on. */
  enabled: (id: string) => boolean
  status: (id: string) => ServerStatus
  /** A backup or restore holds the server. */
  isBusy: (id: string) => boolean
  start: (id: string) => Promise<void>
  log: (id: string, line: string) => void
  emit: (event: AutoRestartEvent) => void
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

interface Pending {
  handle: unknown
  restartAt: number
  attempt: number
}

export class CrashWatcher {
  private readonly deps: CrashWatcherDeps
  private readonly now: () => number
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  private readonly history = new Map<string, number[]>()
  private readonly pending = new Map<string, Pending>()
  private disposed = false

  constructor(deps: CrashWatcherDeps) {
    this.deps = deps
    this.now = deps.now ?? Date.now
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))
  }

  onStatus(event: ServerStatusEvent): void {
    if (this.disposed) return
    const id = event.serverId
    if (event.status !== 'crashed') {
      // The user acted while a restart was waiting.
      if (this.pending.has(id)) this.cancel(id)
      return
    }
    if (!this.deps.enabled(id)) return

    const now = this.now()
    const recent = (this.history.get(id) ?? []).filter((t) => t > now - AUTO_RESTART_WINDOW_MS)
    if (recent.length >= AUTO_RESTART_MAX) {
      this.history.delete(id)
      this.deps.log(
        id,
        `[Blockhost] Crashed ${AUTO_RESTART_MAX + 1} times in 10 minutes; auto-restart stopped.`
      )
      this.deps.emit({ serverId: id, restartAt: null, attempt: AUTO_RESTART_MAX, gaveUp: true })
      return
    }
    recent.push(now)
    this.history.set(id, recent)
    const attempt = recent.length
    this.deps.log(
      id,
      `[Blockhost] Server crashed; restarting in 5 s (attempt ${attempt}/${AUTO_RESTART_MAX})…`
    )
    const existing = this.pending.get(id)
    if (existing) this.clearTimer(existing.handle)
    const restartAt = now + AUTO_RESTART_DELAY_MS
    const handle = this.setTimer(() => void this.fire(id), AUTO_RESTART_DELAY_MS)
    this.pending.set(id, { handle, restartAt, attempt })
    this.deps.emit({ serverId: id, restartAt, attempt })
  }

  /** Stop for good (app quit): drop every pending restart and ignore later events. */
  dispose(): void {
    this.disposed = true
    for (const p of this.pending.values()) this.clearTimer(p.handle)
    this.pending.clear()
  }

  cancel(id: string): void {
    if (this.disposed) return
    const p = this.pending.get(id)
    if (!p) return
    this.clearTimer(p.handle)
    this.pending.delete(id)
    this.deps.emit({ serverId: id, restartAt: null, attempt: p.attempt })
  }

  state(id: string): AutoRestartEvent {
    const p = this.pending.get(id)
    return p
      ? { serverId: id, restartAt: p.restartAt, attempt: p.attempt }
      : { serverId: id, restartAt: null, attempt: 0 }
  }

  forget(id: string): void {
    const p = this.pending.get(id)
    if (p) this.clearTimer(p.handle)
    this.pending.delete(id)
    this.history.delete(id)
  }

  private async fire(id: string): Promise<void> {
    if (this.disposed) return
    const p = this.pending.get(id)
    if (!p) return
    // Clear first so the 'starting' status emitted by start() is not read as a user action.
    this.pending.delete(id)
    const attempt = p.attempt
    if (this.deps.status(id) !== 'crashed' || !this.deps.enabled(id) || this.deps.isBusy(id)) {
      this.deps.emit({ serverId: id, restartAt: null, attempt })
      return
    }
    try {
      await this.deps.start(id)
      this.deps.emit({ serverId: id, restartAt: null, attempt })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.deps.log(id, `[Blockhost] Auto-restart failed: ${message}`)
      this.deps.emit({ serverId: id, restartAt: null, attempt, error: message })
    }
  }
}

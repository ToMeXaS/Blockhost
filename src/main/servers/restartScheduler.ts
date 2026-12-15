import type { ServerRecord, ServerStatus } from '../../shared/types'

export const RESTART_WARNINGS = [
  { beforeMs: 300_000, text: 'Server restarting in 5 minutes.' },
  { beforeMs: 60_000, text: 'Server restarting in 1 minute.' },
  { beforeMs: 10_000, text: 'Server restarting in 10 seconds.' }
] as const

export const RESTART_TICK_MS = 15_000
const LATE_GRACE_MS = 60_000

export interface RestartSchedulerDeps {
  servers: () => ServerRecord[]
  status: (id: string) => ServerStatus
  /** A backup or restore holds the server. */
  isBusy: (id: string) => boolean
  onlineCount: (id: string) => Promise<number>
  say: (id: string, text: string) => void
  restart: (id: string) => Promise<void>
  log: (id: string, line: string) => void
  now?: () => Date
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  setTicker?: (fn: () => void, ms: number) => unknown
  clearTicker?: (handle: unknown) => void
}

interface Scheduled {
  time: string
  key: string
  handles: unknown[]
}

const pad = (n: number): string => String(n).padStart(2, '0')
const dayKey = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export class RestartScheduler {
  private readonly deps: RestartSchedulerDeps
  private readonly now: () => Date
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  private readonly setTicker: (fn: () => void, ms: number) => unknown
  private readonly clearTicker: (handle: unknown) => void
  private readonly handled = new Set<string>()
  private readonly scheduled = new Map<string, Scheduled>()
  private ticker: unknown = null
  private disposed = false

  constructor(deps: RestartSchedulerDeps) {
    this.deps = deps
    this.now = deps.now ?? (() => new Date())
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))
    this.setTicker = deps.setTicker ?? ((fn, ms) => setInterval(fn, ms))
    this.clearTicker =
      deps.clearTicker ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>))
  }

  start(): void {
    if (this.disposed || this.ticker !== null) return
    this.ticker = this.setTicker(() => void this.tick(), RESTART_TICK_MS)
  }

  dispose(): void {
    this.disposed = true
    if (this.ticker !== null) this.clearTicker(this.ticker)
    this.ticker = null
    for (const id of [...this.scheduled.keys()]) this.cancel(id, false)
  }

  async tick(): Promise<void> {
    if (this.disposed) return
    const active = new Map<string, string>()
    for (const rec of this.deps.servers()) {
      if (rec.dailyRestart) active.set(rec.id, rec.dailyRestart.time)
    }
    // A changed or removed setting drops its pending timers and the mark for that day.
    for (const [id, entry] of [...this.scheduled]) {
      if (active.get(id) !== entry.time) this.cancel(id, true)
    }
    this.prune()

    for (const [id, time] of active) {
      if (this.deps.status(id) !== 'running' || this.deps.isBusy(id)) continue
      this.consider(id, time)
    }
  }

  /** Forgets handled days older than yesterday. */
  private prune(): void {
    const now = this.now()
    const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
    for (const key of this.handled) {
      if (key.slice(key.lastIndexOf('@') + 1) < yesterday) this.handled.delete(key)
    }
  }

  private consider(id: string, time: string): void {
    const now = this.now()
    const nowMs = now.getTime()
    const [hh, mm] = time.split(':').map(Number)
    let dueDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0)
    // Today's time is long gone (opened late): look at the next one so its warnings still run.
    if (nowMs - dueDate.getTime() > LATE_GRACE_MS) {
      dueDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hh, mm, 0, 0)
    }
    const due = dueDate.getTime()
    const key = `${id}@${dayKey(dueDate)}`
    if (this.handled.has(key)) return
    if (nowMs < due - RESTART_WARNINGS[0].beforeMs) return
    this.handled.add(key)

    const entry: Scheduled = { time, key, handles: [] }
    this.scheduled.set(id, entry)
    for (const w of RESTART_WARNINGS) {
      const target = due - w.beforeMs
      if (target < nowMs) continue
      entry.handles.push(
        this.setTimer(() => void this.warn(id, entry, target, w.text), target - nowMs)
      )
    }
    entry.handles.push(
      this.setTimer(() => void this.fire(id, entry, due), Math.max(0, due - nowMs))
    )
  }

  private async warn(id: string, entry: Scheduled, target: number, text: string): Promise<void> {
    if (this.disposed || this.scheduled.get(id) !== entry) return
    // Timers stall while the machine sleeps; a stale warning would only confuse players.
    if (this.now().getTime() - target > LATE_GRACE_MS) return
    if (this.deps.status(id) !== 'running') return
    try {
      if ((await this.deps.onlineCount(id)) <= 0) return
      if (this.disposed || this.scheduled.get(id) !== entry) return
      if (this.deps.status(id) !== 'running') return
      this.deps.say(id, text)
    } catch {
      // The server stopped or the count failed; nothing to warn.
    }
  }

  private cancel(id: string, unmark: boolean): void {
    const entry = this.scheduled.get(id)
    if (!entry) return
    for (const h of entry.handles) this.clearTimer(h)
    this.scheduled.delete(id)
    if (unmark) this.handled.delete(entry.key)
  }

  private async fire(id: string, entry: Scheduled, due: number): Promise<void> {
    if (this.disposed || this.scheduled.get(id) !== entry) return
    this.scheduled.delete(id)
    const current = this.deps.servers().find((r) => r.id === id)
    if (current?.dailyRestart?.time !== entry.time) return
    if (this.now().getTime() - due > LATE_GRACE_MS) {
      this.deps.log(
        id,
        '[Blockhost] Daily restart skipped: Blockhost was asleep at the scheduled time.'
      )
      return
    }
    const status = this.deps.status(id)
    if (status !== 'running') {
      this.deps.log(id, `[Blockhost] Daily restart skipped: server is ${status}`)
      return
    }
    if (this.deps.isBusy(id)) {
      this.deps.log(id, '[Blockhost] Daily restart skipped: a backup is in progress')
      return
    }
    if (this.disposed) return
    this.deps.log(id, '[Blockhost] Daily restart')
    try {
      await this.deps.restart(id)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.deps.log(id, `[Blockhost] Daily restart failed: ${message}`)
    }
  }
}

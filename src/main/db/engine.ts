import { rm } from 'node:fs/promises'
import type { DbEngineStatus } from '../../shared/types'
import { AppError } from '../errors'
import type { ChildLike, SpawnFn } from '../servers/process'
import { pathExists } from '../util/fs'
import type { MariaDbBinary } from './binary'
import { newPassword } from './names'
import type { DatabaseRegistry } from './registry'

export const DEFAULT_DB_PORT = 3306
export const MAX_DB_PORT = 3399
export const IDLE_STOP_MS = 60_000
export const STOP_KILL_MS = 10_000
export const READY_POLL_MS = 250
export const READY_TIMEOUT_MS = 30_000
const OUTPUT_TAIL_CHARS = 4096

export interface AdminConnection {
  query(sql: string, params?: unknown[]): Promise<unknown[]>
  end(): Promise<void>
}

export interface DbEngineDeps {
  binary: Pick<MariaDbBinary, 'ensure' | 'isInstalled' | 'exe'>
  registry: Pick<DatabaseRegistry, 'rootPassword' | 'setRootPassword' | 'port' | 'setPort'>
  /** `<root>/mariadb/data` */
  dataDir: string
  spawn: SpawnFn
  kill: (pid: number) => Promise<void>
  /** Runs a short-lived tool to completion. */
  run: (exe: string, args: string[]) => Promise<{ code: number; output: string }>
  isPortFree: (port: number) => Promise<boolean>
  connectAdmin: (port: number, password: string) => Promise<AdminConnection>
  emit: (s: DbEngineStatus) => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
  now?: () => number
}

interface Running {
  child: ChildLike
  port: number
  exited: boolean
  stopping: boolean
  exit: Promise<void>
  output: string
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** The most telling line of a tool's output: the last error line, else the last line. */
function reasonFrom(output: string, fallback: string): string {
  const lines = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const error = [...lines].reverse().find((l) => /\[ERROR\]|error/i.test(l))
  return error ?? lines.at(-1) ?? fallback
}

/**
 * Runs the bundled MariaDB on demand: installs and initialises it on first use,
 * starts it on 127.0.0.1 while anything holds it, and stops it after an idle grace.
 */
export class DbEngine {
  private readonly deps: DbEngineDeps
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  private readonly now: () => number
  private current: DbEngineStatus = { state: 'stopped' }
  private proc: Running | null = null
  private conn: AdminConnection | null = null
  private holds = 0
  private idleTimer: unknown = null
  private startJob: Promise<void> | null = null
  private lock: Promise<void> = Promise.resolve()

  constructor(deps: DbEngineDeps) {
    this.deps = deps
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))
    this.now = deps.now ?? (() => Date.now())
  }

  status(): DbEngineStatus {
    return { ...this.current }
  }

  /** Re-checks whether the engine is installed while it is not running. */
  async refresh(): Promise<DbEngineStatus> {
    const { state } = this.current
    if (state === 'stopped' || state === 'not-installed') {
      this.setStatus({
        state: (await this.deps.binary.isInstalled()) ? 'stopped' : 'not-installed'
      })
    }
    return this.status()
  }

  port(): number | null {
    return this.isUp() ? (this.proc?.port ?? null) : null
  }

  /** Ensures the engine is running; the returned release drops the hold. */
  async hold(_reason: string): Promise<() => void> {
    this.holds++
    this.cancelIdle()
    try {
      await this.ensureRunning()
    } catch (err) {
      this.drop()
      throw err
    }
    let released = false
    return () => {
      if (released) return
      released = true
      this.drop()
    }
  }

  async admin<T>(fn: (c: AdminConnection) => Promise<T>): Promise<T> {
    const release = await this.hold('admin')
    try {
      return await fn(await this.connection())
    } finally {
      release()
    }
  }

  /** Quit path: SHUTDOWN via the admin connection, kill after 10 s. */
  shutdown(): Promise<void> {
    this.cancelIdle()
    return this.serial(() => this.stopEngine())
  }

  private drop(): void {
    this.holds = Math.max(0, this.holds - 1)
    if (this.holds === 0) this.scheduleIdle()
  }

  private scheduleIdle(): void {
    this.cancelIdle()
    this.idleTimer = this.setTimer(() => {
      this.idleTimer = null
      void this.serial(async () => {
        if (this.holds === 0) await this.stopEngine()
      }).catch(() => {})
    }, IDLE_STOP_MS)
  }

  private cancelIdle(): void {
    if (this.idleTimer !== null) this.clearTimer(this.idleTimer)
    this.idleTimer = null
  }

  /** Runs start/stop transitions one at a time. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const job = this.lock.then(fn)
    this.lock = job.then(
      () => undefined,
      () => undefined
    )
    return job
  }

  private isUp(): boolean {
    const proc = this.proc
    return proc !== null && !proc.exited && !proc.stopping && this.current.state === 'running'
  }

  private ensureRunning(): Promise<void> {
    if (this.isUp()) return Promise.resolve()
    if (!this.startJob) {
      this.startJob = this.serial(async () => {
        if (!this.isUp()) await this.start()
      }).finally(() => {
        this.startJob = null
      })
    }
    return this.startJob
  }

  private async start(): Promise<void> {
    try {
      await this.install()
      const password = await this.initialise()
      const port = await this.pickPort()
      this.setStatus({ state: 'starting', port })
      const proc = this.spawnServer(port)
      this.conn = await this.waitReady(proc, password)
      this.setStatus({ state: 'running', port })
    } catch (err) {
      await this.killProc()
      // A missing secure store has its own message the user can act on.
      if (err instanceof AppError && err.code === 'DB_NO_ENCRYPTION') {
        this.setStatus({ state: 'error', message: err.message })
        throw err
      }
      const message = `The database engine could not start: ${errorMessage(err)}`
      this.setStatus({ state: 'error', message })
      throw new AppError('DB_START_FAILED', message)
    }
  }

  private async install(): Promise<void> {
    if (await this.deps.binary.isInstalled()) return
    this.setStatus({ state: 'installing', progress: 0 })
    await this.deps.binary.ensure((progress) => this.setStatus({ state: 'installing', progress }))
  }

  /** Creates the data directory on first use and returns the root password. */
  private async initialise(): Promise<string> {
    const { dataDir, registry } = this.deps
    if (await pathExists(dataDir)) {
      const password = registry.rootPassword()
      if (!password) throw new Error('the root password is missing')
      return password
    }
    const password = newPassword()
    // Stored first so a missing secure store fails before the data directory exists.
    await registry.setRootPassword(password)
    // The password has to go on the command line here; this argv is never logged.
    const result = await this.deps.run(this.deps.binary.exe('mariadb-install-db'), [
      `--datadir=${dataDir}`,
      `--password=${password}`
    ])
    if (result.code !== 0) {
      await rm(dataDir, { recursive: true, force: true }).catch(() => {})
      throw new Error(reasonFrom(result.output, `setup exited with code ${result.code}`))
    }
    return password
  }

  private async pickPort(): Promise<number> {
    const { registry, isPortFree } = this.deps
    const saved = registry.port()
    if (saved !== null && (await isPortFree(saved))) return saved
    for (let p = DEFAULT_DB_PORT; p <= MAX_DB_PORT; p++) {
      if (p === saved) continue
      if (await isPortFree(p)) {
        await registry.setPort(p)
        return p
      }
    }
    throw new Error(`no free port between ${DEFAULT_DB_PORT} and ${MAX_DB_PORT}`)
  }

  private spawnServer(port: number): Running {
    const { dataDir } = this.deps
    const child = this.deps.spawn(
      this.deps.binary.exe('mariadbd'),
      [`--datadir=${dataDir}`, `--port=${port}`, '--bind-address=127.0.0.1', '--console'],
      dataDir
    )
    let onExit: () => void = () => {}
    const proc: Running = {
      child,
      port,
      exited: false,
      stopping: false,
      exit: new Promise<void>((resolve) => (onExit = resolve)),
      output: ''
    }
    const collect = (chunk: Buffer | string): void => {
      proc.output = (proc.output + chunk.toString()).slice(-OUTPUT_TAIL_CHARS)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    let finished = false
    const finish = (code: number | null, error?: Error): void => {
      if (finished) return
      finished = true
      proc.exited = true
      if (error) collect(`\n${error.message}\n`)
      onExit()
      this.onExit(proc, code)
    }
    child.on('close', (code) => finish(code))
    child.on('error', (err) => finish(null, err))
    this.proc = proc
    return proc
  }

  private onExit(proc: Running, code: number | null): void {
    if (this.proc !== proc) return
    this.proc = null
    this.closeConnection()
    // Exits during start or a requested stop are reported by those paths.
    if (proc.stopping || this.current.state !== 'running') return
    this.setStatus({
      state: 'stopped',
      message: `The database engine stopped unexpectedly (exit code ${code ?? 'unknown'})`
    })
  }

  private async waitReady(proc: Running, password: string): Promise<AdminConnection> {
    const deadline = this.now() + READY_TIMEOUT_MS
    for (;;) {
      if (proc.exited) {
        throw new Error(reasonFrom(proc.output, 'the engine exited during startup'))
      }
      try {
        const conn = await this.deps.connectAdmin(proc.port, password)
        if (!proc.exited) return conn
        await conn.end().catch(() => {})
        continue
      } catch {
        // Not accepting connections yet.
      }
      if (this.now() >= deadline) throw new Error('it did not accept connections within 30 seconds')
      await this.sleep(READY_POLL_MS)
    }
  }

  private async connection(): Promise<AdminConnection> {
    if (this.conn) return this.conn
    const port = this.port()
    const password = this.deps.registry.rootPassword()
    if (port === null || !password) {
      throw new AppError(
        'DB_START_FAILED',
        'The database engine could not start: it is not running'
      )
    }
    this.conn = await this.deps.connectAdmin(port, password)
    return this.conn
  }

  private closeConnection(): void {
    const conn = this.conn
    this.conn = null
    if (conn) void conn.end().catch(() => {})
  }

  private async stopEngine(): Promise<void> {
    const proc = this.proc
    if (!proc || proc.exited) return
    proc.stopping = true
    try {
      const password = this.deps.registry.rootPassword()
      const conn =
        this.conn ?? (password ? await this.deps.connectAdmin(proc.port, password) : null)
      this.conn = conn
      // The server drops the connection as it shuts down, so the reply may be an error.
      await conn?.query('SHUTDOWN').catch(() => {})
    } catch {
      // Could not reach it; the kill below takes over.
    }
    if (!(await this.waitExit(proc, STOP_KILL_MS))) await this.killProc()
    this.closeConnection()
    if (this.proc === proc) this.proc = null
    this.setStatus({ state: 'stopped' })
  }

  /** Kills the current process tree (if any) and waits briefly for it to exit. */
  private async killProc(): Promise<void> {
    const proc = this.proc
    if (!proc) return
    proc.stopping = true
    if (!proc.exited && proc.child.pid) {
      await this.deps.kill(proc.child.pid).catch(() => {})
      await this.waitExit(proc, STOP_KILL_MS)
    }
    this.closeConnection()
    if (this.proc === proc) this.proc = null
  }

  private waitExit(proc: Running, ms: number): Promise<boolean> {
    if (proc.exited) return Promise.resolve(true)
    return new Promise((resolve) => {
      const timer = this.setTimer(() => resolve(false), ms)
      void proc.exit.then(() => {
        this.clearTimer(timer)
        resolve(true)
      })
    })
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => this.setTimer(resolve, ms))
  }

  private setStatus(s: DbEngineStatus): void {
    this.current = s
    this.deps.emit({ ...s })
  }
}

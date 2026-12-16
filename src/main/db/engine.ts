import { execFile } from 'node:child_process'
import { readdir, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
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
export const CONNECT_ATTEMPT_MS = 3_000
export const AUTO_RESTART_MS = 5_000
const OUTPUT_TAIL_CHARS = 4096

const CLOSING_MESSAGE = 'Blockhost is closing.'
const SETUP_FAILED = "The database files couldn't be set up"
const LOCKED_MESSAGE = "Windows couldn't unlock the database passwords."

export interface AdminConnection {
  query(sql: string, params?: unknown[]): Promise<unknown[]>
  end(): Promise<void>
}

export interface DbEngineDeps {
  binary: Pick<MariaDbBinary, 'ensure' | 'isInstalled' | 'exe'>
  registry: Pick<DatabaseRegistry, 'rootPassword' | 'setRootPassword' | 'port' | 'setPort' | 'list'>
  /** `<root>/mariadb/data` */
  dataDir: string
  spawn: SpawnFn
  kill: (pid: number) => Promise<void>
  /** Runs a short-lived tool to completion. */
  run: (exe: string, args: string[]) => Promise<{ code: number; output: string }>
  isPortFree: (port: number) => Promise<boolean>
  connectAdmin: (port: number, password: string) => Promise<AdminConnection>
  emit: (s: DbEngineStatus) => void
  /** True if the PID belongs to a running mariadbd.exe; guards against killing a reused PID. */
  isMariaDbProcess?: (pid: number) => Promise<boolean>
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

class ClosingError extends Error {
  constructor() {
    super(CLOSING_MESSAGE)
  }
}

/** Closes a connection, ignoring any failure (sync or async); a broken one may reject. */
function endQuietly(conn: AdminConnection): void {
  try {
    void Promise.resolve(conn.end()).catch(() => {})
  } catch {
    // Already gone.
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** The most telling line of a tool's output: the last `[ERROR]` line, else any error line, else the last line. */
export function reasonFrom(output: string, fallback: string): string {
  const lines = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .reverse()
  return (
    lines.find((l) => l.includes('[ERROR]')) ??
    lines.find((l) => /error/i.test(l)) ??
    lines[0] ??
    fallback
  )
}

export function defaultIsMariaDbProcess(pid: number): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(
      'tasklist',
      ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
      // A slow or failed lookup counts as "not mariadbd", so nothing is killed on a guess.
      { windowsHide: true, timeout: 5_000 },
      (err, stdout) => resolve(!err && /"mariadbd\.exe"/i.test(String(stdout)))
    )
  })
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
  private readonly isMariaDbProcess: (pid: number) => Promise<boolean>
  private current: DbEngineStatus = { state: 'stopped' }
  private proc: Running | null = null
  private conn: AdminConnection | null = null
  private connecting: Promise<AdminConnection> | null = null
  private holds = 0
  private idleTimer: unknown = null
  private restartTimer: unknown = null
  private startJob: Promise<void> | null = null
  private lock: Promise<void> = Promise.resolve()
  private closing = false
  private signalClosing: () => void = () => {}
  private closed!: Promise<void>
  /** Secrets scrubbed from every message the engine emits or throws. */
  private readonly secrets = new Set<string>()

  constructor(deps: DbEngineDeps) {
    this.deps = deps
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))
    this.now = deps.now ?? (() => Date.now())
    this.isMariaDbProcess = deps.isMariaDbProcess ?? defaultIsMariaDbProcess
    this.armClosing()
  }

  private armClosing(): void {
    this.closed = new Promise<void>((resolve) => (this.signalClosing = resolve))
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

  /**
   * Starts the engine again after it failed (or while something needs it but it is stopped);
   * the hold is released at once, so the usual idle stop applies. Resolves with the status.
   */
  async retry(): Promise<DbEngineStatus> {
    this.cancelRestart()
    const { state } = this.current
    if (state === 'error' || (state === 'stopped' && this.holds > 0)) {
      try {
        const release = await this.hold('retry')
        release()
      } catch {
        // The status carries the reason.
      }
    }
    return this.status()
  }

  async admin<T>(fn: (c: AdminConnection) => Promise<T>): Promise<T> {
    const release = await this.hold('admin')
    try {
      const conn = await this.connection()
      try {
        return await fn(conn)
      } catch (err) {
        if ((err as { code?: unknown } | null)?.code !== 'DB_DISCONNECTED') throw err
        // The connection dropped under us: reconnect once and retry.
        this.dropConnection(conn)
        return await fn(await this.connection())
      }
    } finally {
      release()
    }
  }

  /** Quit path: abandons any start, then SHUTDOWN via the admin connection, kill after 10 s. */
  shutdown(): Promise<void> {
    this.closing = true
    this.signalClosing()
    this.cancelIdle()
    this.cancelRestart()
    return this.serial(() => this.stopEngine())
  }

  /** Undoes shutdown() when the quit it was for did not happen (e.g. an update failed to install). */
  reopen(): void {
    if (!this.closing) return
    this.closing = false
    this.armClosing()
    if (this.holds === 0) this.scheduleIdle()
  }

  private drop(): void {
    this.holds = Math.max(0, this.holds - 1)
    if (this.holds === 0 && !this.closing) this.scheduleIdle()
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

  /** One automatic restart, a little after an unexpected exit, while something still needs it. */
  private scheduleRestart(): void {
    this.cancelRestart()
    this.restartTimer = this.setTimer(() => {
      this.restartTimer = null
      if (this.closing || this.holds === 0 || this.current.state !== 'error') return
      console.log('[db] restarting the database engine after it stopped unexpectedly')
      void this.retry().then((s) => {
        if (s.state === 'error')
          console.warn(`[db] the database engine did not restart: ${s.message}`)
      })
    }, AUTO_RESTART_MS)
  }

  private cancelRestart(): void {
    if (this.restartTimer !== null) this.clearTimer(this.restartTimer)
    this.restartTimer = null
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
    if (this.closing) return Promise.reject(new AppError('DB_START_FAILED', CLOSING_MESSAGE))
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

  private checkClosing(): void {
    if (this.closing) throw new ClosingError()
  }

  /** Waits for `p`, but gives up as soon as shutdown() is called. */
  private async untilClosing<T>(p: Promise<T>): Promise<T> {
    const result = await Promise.race([
      p.then((value) => ({ value })),
      this.closed.then(() => null)
    ])
    if (result === null) throw new ClosingError()
    return result.value
  }

  private async start(): Promise<void> {
    try {
      this.checkClosing()
      await this.install()
      this.checkClosing()
      const password = await this.initialise()
      this.checkClosing()
      await this.reclaimOrphan(password)
      this.checkClosing()
      const { port, moved } = await this.pickPort()
      this.checkClosing()
      this.setStatus({ state: 'starting', port })
      const proc = this.spawnServer(port)
      await this.waitReady(proc, password)
      // Plugins configured with the old port can't connect until the user updates them.
      this.setStatus(
        moved
          ? {
              state: 'running',
              port,
              message: `The database port changed to ${port}. Update your plugin configs.`
            }
          : { state: 'running', port }
      )
    } catch (err) {
      await this.killProc()
      if (err instanceof ClosingError) {
        this.setStatus({ state: 'stopped' })
        throw new AppError('DB_START_FAILED', CLOSING_MESSAGE)
      }
      // These have their own messages the user can act on.
      if (
        err instanceof AppError &&
        (err.code === 'DB_NO_ENCRYPTION' || err.code === 'DB_LOCKED')
      ) {
        this.setStatus({ state: 'error', message: err.message })
        throw err
      }
      const message = this.scrub(`The database engine could not start: ${errorMessage(err)}`)
      this.setStatus({ state: 'error', message })
      throw new AppError('DB_START_FAILED', message)
    }
  }

  private async install(): Promise<void> {
    if (await this.deps.binary.isInstalled()) return
    this.setStatus({ state: 'installing', progress: 0 })
    await this.untilClosing(
      this.deps.binary.ensure((progress) => {
        if (!this.closing) this.setStatus({ state: 'installing', progress })
      })
    )
  }

  private readRootPassword(): string | null {
    try {
      return this.deps.registry.rootPassword()
    } catch (err) {
      if (err instanceof AppError) throw err
      // The secure store could not decrypt it (for example after a Windows profile change).
      throw new AppError('DB_LOCKED', LOCKED_MESSAGE)
    }
  }

  /** Creates the data directory on first use and returns the root password. */
  private async initialise(): Promise<string> {
    const { dataDir, registry } = this.deps
    if (await pathExists(dataDir)) {
      const saved = this.readRootPassword()
      if (saved) {
        this.secrets.add(saved)
        return saved
      }
      // Without the root password the data is unreachable. If nothing was ever registered,
      // keep the old files aside and start fresh; otherwise refuse rather than lose data.
      if (registry.list().length > 0) throw new AppError('DB_LOCKED', LOCKED_MESSAGE)
      // A leftover engine would hold the files open during the move.
      await this.reclaimOrphan(null)
      this.checkClosing()
      await rename(dataDir, `${dataDir}.orphaned-${this.now()}`)
    }

    const password = newPassword()
    this.secrets.add(password)
    // Stored first so a missing secure store fails before any data directory exists.
    await registry.setRootPassword(password)

    // Set up in a side directory so a failed run never leaves a half-made data directory.
    const tmp = `${dataDir}.tmp`
    await rm(tmp, { recursive: true, force: true })
    try {
      let result: { code: number; output: string }
      try {
        // The password has to go on the command line here; this argv is never logged,
        // and errors from the run are replaced so it can't leak through them.
        // The Windows mariadb-install-db rejects --no-defaults (exit code 2); it bootstraps
        // with its own generated my.ini, so a system-wide one does not leak in anyway.
        result = await this.deps.run(this.deps.binary.exe('mariadb-install-db'), [
          `--datadir=${tmp}`,
          `--password=${password}`
        ])
      } catch {
        throw new Error(`${SETUP_FAILED}.`)
      }
      if (result.code !== 0) throw new Error(`${SETUP_FAILED} (exit code ${result.code}).`)
      await rename(tmp, dataDir)
    } finally {
      await rm(tmp, { recursive: true, force: true }).catch(() => {})
    }
    return password
  }

  /**
   * Stops a mariadbd left running by an earlier Blockhost that didn't shut down cleanly:
   * SHUTDOWN over the saved port (when we know the root password), then any live PID
   * named in the data directory's pid files. Bounded, and gives up promptly on quit.
   */
  private async reclaimOrphan(password: string | null): Promise<void> {
    const { registry, isPortFree, dataDir } = this.deps
    const saved = registry.port()
    if (password && saved !== null && !(await isPortFree(saved))) {
      const attempt = this.connectWithin(saved, password, CONNECT_ATTEMPT_MS)
      let conn: AdminConnection | null = null
      try {
        conn = await this.untilClosing(attempt)
      } catch (err) {
        if (err instanceof ClosingError) {
          void attempt.then(endQuietly, () => {})
          throw err
        }
        // Something else owns the port; pickPort moves on.
      }
      if (conn) {
        const owned = conn
        // Fired in the background: the reply may never come, so only the port is awaited.
        void owned
          .query('SHUTDOWN')
          .catch(() => {})
          .finally(() => endQuietly(owned))
        const deadline = this.now() + STOP_KILL_MS
        while (!(await isPortFree(saved)) && this.now() < deadline) {
          this.checkClosing()
          await this.untilClosing(this.sleep(READY_POLL_MS))
        }
        this.checkClosing()
      }
    }

    let names: string[] = []
    try {
      names = (await readdir(dataDir)).filter((n) => n.toLowerCase().endsWith('.pid'))
    } catch {
      return
    }
    for (const name of names) {
      const file = join(dataDir, name)
      try {
        const pid = Number.parseInt((await readFile(file, 'utf8')).trim(), 10)
        if (Number.isInteger(pid) && pid > 0 && (await this.isMariaDbProcess(pid))) {
          await this.deps.kill(pid)
        }
        await rm(file, { force: true })
      } catch {
        // Best effort; a live server will make the start fail with a clear reason.
      }
    }
  }

  /** The saved port if it is free, else the first free one; `moved` when the saved one is lost. */
  private async pickPort(): Promise<{ port: number; moved: boolean }> {
    const { registry, isPortFree } = this.deps
    const saved = registry.port()
    if (saved !== null && (await isPortFree(saved))) return { port: saved, moved: false }
    for (let p = DEFAULT_DB_PORT; p <= MAX_DB_PORT; p++) {
      if (p === saved) continue
      if (await isPortFree(p)) {
        await registry.setPort(p)
        if (saved !== null)
          console.warn(`[db] port ${saved} is in use, so the engine moved to ${p}`)
        return { port: p, moved: saved !== null }
      }
    }
    throw new Error(`no free port between ${DEFAULT_DB_PORT} and ${MAX_DB_PORT}`)
  }

  private spawnServer(port: number): Running {
    const { dataDir } = this.deps
    // --no-defaults must come first; it keeps a system-wide my.ini from leaking in.
    const child = this.deps.spawn(
      this.deps.binary.exe('mariadbd'),
      [
        '--no-defaults',
        `--datadir=${dataDir}`,
        `--port=${port}`,
        '--bind-address=127.0.0.1',
        '--console'
      ],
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
    const finish = (error?: Error): void => {
      if (finished) return
      finished = true
      proc.exited = true
      if (error) collect(`\n${error.message}\n`)
      onExit()
      this.onExit(proc)
    }
    child.on('close', () => finish())
    child.on('error', (err) => finish(err))
    this.proc = proc
    return proc
  }

  private onExit(proc: Running): void {
    if (this.proc !== proc) return
    this.proc = null
    this.closeConnection()
    // Exits during start or a requested stop are reported by those paths.
    if (proc.stopping || this.current.state !== 'running') return
    this.setStatus({ state: 'error', message: 'The database engine stopped unexpectedly.' })
    if (this.holds > 0) this.scheduleRestart()
  }

  /** Polls until the engine accepts an admin connection; the probe connection is closed. */
  private async waitReady(proc: Running, password: string): Promise<void> {
    const deadline = this.now() + READY_TIMEOUT_MS
    for (;;) {
      this.checkClosing()
      if (proc.exited) {
        throw new Error(reasonFrom(proc.output, 'the engine exited during startup'))
      }
      const budget = Math.min(CONNECT_ATTEMPT_MS, deadline - this.now())
      if (budget > 0) {
        const attempt = this.connectWithin(proc.port, password, budget)
        try {
          const conn = await this.untilClosing(attempt)
          endQuietly(conn)
          if (!proc.exited) return
          continue
        } catch (err) {
          if (err instanceof ClosingError) {
            // Close a connection that arrives after we gave up.
            attempt.then(
              (c) => endQuietly(c),
              () => {}
            )
            throw err
          }
          // Not accepting connections yet.
        }
      }
      if (this.now() >= deadline) throw new Error('it did not accept connections within 30 seconds')
      await this.untilClosing(this.sleep(READY_POLL_MS))
    }
  }

  /** connectAdmin with a time limit; a connection that arrives late is closed. */
  private connectWithin(port: number, password: string, ms: number): Promise<AdminConnection> {
    return new Promise((resolve, reject) => {
      let settled = false
      const timer = this.setTimer(() => {
        if (settled) return
        settled = true
        reject(new Error('timed out connecting to the database engine'))
      }, ms)
      this.deps.connectAdmin(port, password).then(
        (conn) => {
          if (settled) {
            endQuietly(conn)
            return
          }
          settled = true
          this.clearTimer(timer)
          resolve(conn)
        },
        (err: unknown) => {
          if (settled) return
          settled = true
          this.clearTimer(timer)
          reject(err instanceof Error ? err : new Error(String(err)))
        }
      )
    })
  }

  /** The shared admin connection; concurrent callers share one in-flight connect. */
  private connection(): Promise<AdminConnection> {
    if (this.conn) return Promise.resolve(this.conn)
    if (this.connecting) return this.connecting
    const proc = this.proc
    const port = this.port()
    const password = this.readRootPassword()
    if (!proc || port === null || !password) {
      return Promise.reject(
        new AppError('DB_START_FAILED', 'The database engine could not start: it is not running')
      )
    }
    const job = this.connectWithin(port, password, CONNECT_ATTEMPT_MS)
      .then(async (conn) => {
        if (this.proc !== proc || proc.exited || proc.stopping) {
          endQuietly(conn)
          throw new AppError('DB_START_FAILED', 'The database engine stopped')
        }
        this.conn = conn
        return conn
      })
      .catch((err: unknown) => {
        throw err instanceof AppError
          ? err
          : new AppError(
              'DB_START_FAILED',
              this.scrub(`The database engine could not start: ${errorMessage(err)}`)
            )
      })
      .finally(() => {
        if (this.connecting === job) this.connecting = null
      })
    this.connecting = job
    return job
  }

  private closeConnection(): void {
    const conn = this.conn
    this.conn = null
    if (conn) endQuietly(conn)
  }

  /** Forgets `conn` if it is still the cached connection, and closes it. */
  private dropConnection(conn: AdminConnection): void {
    if (this.conn === conn) this.conn = null
    endQuietly(conn)
  }

  private async stopEngine(): Promise<void> {
    const proc = this.proc
    if (!proc || proc.exited) return
    proc.stopping = true
    this.setStatus({ state: 'stopping' })
    // The 10 s kill window starts now; the SHUTDOWN attempt races inside it.
    const exited = this.waitExit(proc, STOP_KILL_MS)
    void this.requestShutdown(proc)
    if (!(await exited)) await this.killProc(proc)
    this.closeConnection()
    if (this.proc === proc) this.proc = null
    this.setStatus({ state: 'stopped' })
  }

  private async requestShutdown(proc: Running): Promise<void> {
    try {
      let conn = this.conn
      let owned = false
      if (!conn) {
        const password = this.readRootPassword()
        if (!password) return
        conn = await this.connectWithin(proc.port, password, STOP_KILL_MS)
        owned = true
      }
      // The server drops the connection as it shuts down, so the reply may be an error.
      await conn.query('SHUTDOWN').catch(() => {})
      // The connection is dead after SHUTDOWN either way.
      if (owned) endQuietly(conn)
      else this.dropConnection(conn)
    } catch {
      // Could not reach it; the kill takes over.
    }
  }

  /** Kills the process tree and waits up to 10 s for it to exit. */
  private async killProc(target: Running | null = this.proc): Promise<void> {
    const proc = target
    if (!proc) return
    proc.stopping = true
    if (!proc.exited && proc.child.pid) {
      const pid = proc.child.pid
      await this.deps.kill(pid).catch(() => {})
      if (!(await this.waitExit(proc, STOP_KILL_MS))) {
        console.warn(`[db] mariadbd (pid ${pid}) did not exit within 10 s of being killed`)
      }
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

  private scrub(message: string): string {
    let out = message
    for (const secret of this.secrets) out = out.split(secret).join('***')
    return out
  }

  private setStatus(s: DbEngineStatus): void {
    const next = s.message === undefined ? s : { ...s, message: this.scrub(s.message) }
    this.current = next
    this.deps.emit({ ...next })
  }
}

import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DbEngineStatus } from '../../shared/types'
import type { ChildLike } from '../servers/process'
import { AppError } from '../errors'
import { pathExists } from '../util/fs'
import {
  AUTO_RESTART_MS,
  DbEngine,
  IDLE_STOP_MS,
  reasonFrom,
  STOP_KILL_MS,
  type AdminConnection
} from './engine'

class FakeChild extends EventEmitter {
  pid = 777
  stdout = new PassThrough()
  stderr = new PassThrough()
  stdin = new PassThrough()

  exit(code: number | null): void {
    this.stdout.end()
    this.stderr.end()
    this.emit('close', code)
  }
}

interface Timer {
  fn: () => void
  at: number
  cleared: boolean
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}

const never = <T>(): Promise<T> => new Promise<T>(() => {})

let base: string

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'bh-engine-'))
})

afterEach(async () => {
  vi.restoreAllMocks()
  await rm(base, { recursive: true, force: true })
})

/** The --datadir value from an argument list, wherever it sits. */
const datadirArg = (args: string[]): string =>
  (args.find((a) => a.startsWith('--datadir=')) ?? '').slice('--datadir='.length)

function setup(
  opts: {
    installed?: boolean
    dataExists?: boolean
    savedPort?: number
    busy?: number[]
    exitOnShutdown?: boolean
    databases?: number
  } = {}
) {
  let clock = 0
  const timers: Timer[] = []
  const statuses: DbEngineStatus[] = []
  const children: FakeChild[] = []
  const dataDir = join(base, 'mariadb', 'data')
  let installed = opts.installed ?? true
  let rootPassword: string | null = opts.dataExists ? 'saved-root' : null
  let savedPort: number | null = opts.savedPort ?? null
  const busy = new Set(opts.busy ?? [])
  const queries: string[] = []
  const makeConn = (): AdminConnection => ({
    query: vi.fn(async (sql: string) => {
      queries.push(sql)
      if (sql === 'SHUTDOWN' && (opts.exitOnShutdown ?? true)) {
        setImmediate(() => children.at(-1)?.exit(0))
      }
      return []
    }),
    end: vi.fn(async () => {})
  })
  const conns: AdminConnection[] = []
  let connectImpl: (port: number, password: string) => Promise<AdminConnection> = async () => {
    const c = makeConn()
    conns.push(c)
    return c
  }

  const binary = {
    isInstalled: vi.fn(async () => installed),
    ensure: vi.fn(async (onProgress?: (p: number) => void) => {
      onProgress?.(50)
      onProgress?.(100)
      installed = true
    }),
    exe: vi.fn((name: string) => `C:/mdb/bin/${name}.exe`)
  }
  const registry = {
    rootPassword: vi.fn(() => rootPassword),
    setRootPassword: vi.fn(async (p: string) => {
      rootPassword = p
    }),
    port: vi.fn(() => savedPort),
    setPort: vi.fn(async (p: number) => {
      savedPort = p
    }),
    list: vi.fn(() => Array.from({ length: opts.databases ?? 0 }) as never[])
  }
  const run = vi.fn(async (_exe: string, args: string[]) => {
    await mkdir(join(datadirArg(args), 'mysql'), { recursive: true })
    return { code: 0, output: '' }
  })
  const spawn = vi.fn((_cmd: string, _args: string[], _cwd: string) => {
    const child = new FakeChild()
    children.push(child)
    return child as unknown as ChildLike
  })
  const kill = vi.fn(async (_pid: number) => {})
  const connectAdmin = vi.fn((port: number, password: string) => connectImpl(port, password))
  const isMariaDbProcess = vi.fn(async (_pid: number) => false)

  const engine = new DbEngine({
    binary: binary as never,
    registry: registry as never,
    dataDir,
    spawn,
    kill,
    run,
    isPortFree: async (p) => !busy.has(p),
    connectAdmin,
    isMariaDbProcess,
    emit: (s) => void statuses.push(s),
    now: () => clock,
    setTimer: (fn, ms) => {
      const t: Timer = { fn, at: clock + ms, cleared: false }
      timers.push(t)
      return t
    },
    clearTimer: (h) => {
      ;(h as Timer).cleared = true
    }
  })

  const advance = async (ms: number): Promise<void> => {
    const target = clock + ms
    for (;;) {
      await flush()
      const next = timers.filter((t) => !t.cleared && t.at <= target).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      next.cleared = true
      clock = Math.max(clock, next.at)
      next.fn()
    }
    clock = target
    await flush()
  }

  return {
    engine,
    statuses,
    children,
    dataDir,
    binary,
    registry,
    run,
    spawn,
    kill,
    connectAdmin,
    isMariaDbProcess,
    conns,
    makeConn,
    queries,
    busy,
    advance,
    setConnect: (fn: typeof connectImpl) => (connectImpl = fn),
    rootPassword: () => rootPassword
  }
}

type Failure = { code: string; message: string }

describe('DbEngine start', () => {
  it('installs, initialises in a side directory and starts on first hold', async () => {
    const t = setup({ installed: false })
    const release = await t.engine.hold('test')

    expect(t.binary.ensure).toHaveBeenCalledTimes(1)
    expect(t.statuses.slice(0, 3)).toEqual([
      { state: 'installing', progress: 0 },
      { state: 'installing', progress: 50 },
      { state: 'installing', progress: 100 }
    ])

    const password = t.rootPassword()
    expect(password).toMatch(/^[A-Za-z0-9]{32}$/)
    // The Windows mariadb-install-db exits with code 2 on --no-defaults.
    expect(t.run).toHaveBeenCalledWith('C:/mdb/bin/mariadb-install-db.exe', [
      `--datadir=${t.dataDir}.tmp`,
      `--password=${password}`
    ])
    expect(await pathExists(join(t.dataDir, 'mysql'))).toBe(true)
    expect(await pathExists(`${t.dataDir}.tmp`)).toBe(false)

    expect(t.registry.setPort).toHaveBeenCalledWith(3306)
    expect(t.spawn).toHaveBeenCalledWith(
      'C:/mdb/bin/mariadbd.exe',
      [
        '--no-defaults',
        `--datadir=${t.dataDir}`,
        '--port=3306',
        '--bind-address=127.0.0.1',
        '--console'
      ],
      t.dataDir
    )
    expect(t.connectAdmin).toHaveBeenCalledWith(3306, password)
    // The readiness probe is not kept open.
    expect(t.conns[0].end).toHaveBeenCalled()
    expect(t.statuses.slice(-2)).toEqual([
      { state: 'starting', port: 3306 },
      { state: 'running', port: 3306 }
    ])
    expect(t.engine.status()).toEqual({ state: 'running', port: 3306 })
    expect(t.engine.port()).toBe(3306)
    release()
  })

  it('removes a stale side directory before initialising', async () => {
    const t = setup()
    await mkdir(`${t.dataDir}.tmp`, { recursive: true })
    await writeFile(join(`${t.dataDir}.tmp`, 'stale.txt'), 'x')
    t.run.mockImplementationOnce(async (_exe, args) => {
      const dir = datadirArg(args)
      expect(await pathExists(join(dir, 'stale.txt'))).toBe(false)
      await mkdir(join(dir, 'mysql'), { recursive: true })
      return { code: 0, output: '' }
    })
    await t.engine.hold('a')
    expect(t.run).toHaveBeenCalledTimes(1)
  })

  it('skips initialisation when the data directory exists', async () => {
    const t = setup({ dataExists: true })
    await mkdir(t.dataDir, { recursive: true })
    await t.engine.hold('test')
    expect(t.run).not.toHaveBeenCalled()
    expect(t.registry.setRootPassword).not.toHaveBeenCalled()
    expect(t.connectAdmin).toHaveBeenCalledWith(3306, 'saved-root')
  })

  it('sets an unreachable data directory aside when no databases are registered', async () => {
    const t = setup()
    await mkdir(join(t.dataDir, 'mysql'), { recursive: true })
    await t.engine.hold('a')
    expect(t.run).toHaveBeenCalledTimes(1)
    const siblings = await readdir(join(base, 'mariadb'))
    expect(siblings.sort()).toEqual(['data', 'data.orphaned-0'])
    expect(t.engine.status().state).toBe('running')
  })

  it('refuses with DB_LOCKED when databases exist but the root password is gone', async () => {
    const t = setup({ databases: 2 })
    await mkdir(join(t.dataDir, 'mysql'), { recursive: true })
    const err = (await t.engine.hold('a').catch((e: unknown) => e)) as Failure
    expect(err.code).toBe('DB_LOCKED')
    expect(err.message).toBe("Windows couldn't unlock the database passwords.")
    expect(t.engine.status()).toEqual({ state: 'error', message: err.message })
    expect(t.run).not.toHaveBeenCalled()
    expect(await readdir(join(base, 'mariadb'))).toEqual(['data'])
  })

  it('reports DB_LOCKED when the saved root password cannot be decrypted', async () => {
    const t = setup({ dataExists: true })
    await mkdir(t.dataDir, { recursive: true })
    t.registry.rootPassword.mockImplementation(() => {
      throw new Error('decrypt failed')
    })
    const err = (await t.engine.hold('a').catch((e: unknown) => e)) as Failure
    expect(err.code).toBe('DB_LOCKED')
  })

  it('reuses the running engine for a second hold', async () => {
    const t = setup()
    const [a, b] = await Promise.all([t.engine.hold('a'), t.engine.hold('b')])
    await t.engine.hold('c')
    expect(t.spawn).toHaveBeenCalledTimes(1)
    a()
    b()
  })
})

describe('DbEngine initialisation failures', () => {
  it('cleans up after a non-zero exit and recovers on the next start', async () => {
    const t = setup()
    t.run.mockImplementationOnce(async (_exe, args) => {
      await mkdir(join(datadirArg(args), 'mysql'), { recursive: true })
      return { code: 1, output: 'ERROR: could not create database' }
    })
    const err = (await t.engine.hold('a').catch((e: unknown) => e)) as Failure
    expect(err.code).toBe('DB_START_FAILED')
    expect(err.message).toBe(
      "The database engine could not start: The database files couldn't be set up (exit code 1)."
    )
    expect(await pathExists(t.dataDir)).toBe(false)
    expect(await pathExists(`${t.dataDir}.tmp`)).toBe(false)
    expect(t.spawn).not.toHaveBeenCalled()

    await t.engine.hold('b')
    expect(t.engine.status().state).toBe('running')
    expect(await pathExists(join(t.dataDir, 'mysql'))).toBe(true)
  })

  it('never leaks the root password when the setup tool fails to run', async () => {
    const t = setup()
    t.run.mockImplementationOnce(async (exe, args) => {
      await mkdir(datadirArg(args), { recursive: true })
      throw new Error(`spawn failed: ${exe} ${args.join(' ')}`)
    })
    const err = (await t.engine.hold('a').catch((e: unknown) => e)) as Failure
    const password = t.rootPassword() as string
    expect(err.code).toBe('DB_START_FAILED')
    expect(err.message).toBe(
      "The database engine could not start: The database files couldn't be set up."
    )
    expect(err.message).not.toContain(password)
    expect(JSON.stringify(t.statuses)).not.toContain(password)
    expect(await pathExists(`${t.dataDir}.tmp`)).toBe(false)
    expect(await pathExists(t.dataDir)).toBe(false)

    await t.engine.hold('b')
    expect(t.engine.status().state).toBe('running')
  })

  it('scrubs the root password from engine output used as a reason', async () => {
    const t = setup({ dataExists: true })
    await mkdir(t.dataDir, { recursive: true })
    t.setConnect(async () => {
      throw new Error('ECONNREFUSED')
    })
    const caught = t.engine.hold('a').catch((e: unknown) => e)
    await vi.waitFor(() => expect(t.connectAdmin).toHaveBeenCalled())
    t.children[0].stderr.write('[ERROR] bad option --password=saved-root\n')
    await t.advance(0)
    t.children[0].exit(1)
    await t.advance(250)
    const err = (await caught) as Failure
    expect(err.message).toBe(
      'The database engine could not start: [ERROR] bad option --password=***'
    )
    expect(JSON.stringify(t.statuses)).not.toContain('saved-root')
  })
})

describe('DbEngine readiness', () => {
  it('reports DB_START_FAILED and an error state when the engine exits during startup', async () => {
    const t = setup()
    t.setConnect(async () => {
      throw new Error('ECONNREFUSED')
    })
    const caught = t.engine.hold('a').catch((e: unknown) => e)
    await vi.waitFor(() => expect(t.connectAdmin).toHaveBeenCalled())
    t.children[0].stderr.write('2026-12-16 [ERROR] Do you already have another server running?\n')
    t.children[0].stderr.write('2026-12-16 [Note] Aborting, see error log\n')
    await t.advance(0)
    t.children[0].exit(1)
    await t.advance(250)

    const err = (await caught) as Failure
    expect(err.code).toBe('DB_START_FAILED')
    expect(err.message).toBe(
      'The database engine could not start: 2026-12-16 [ERROR] Do you already have another server running?'
    )
    expect(t.engine.status()).toEqual({ state: 'error', message: err.message })
    expect(t.engine.port()).toBeNull()
  })

  it('gives up after 30 s when connections are refused and kills the engine', async () => {
    const t = setup()
    t.setConnect(async () => {
      throw new Error('ECONNREFUSED')
    })
    t.kill.mockImplementation(async () => t.children[0].exit(1))
    const caught = t.engine.hold('a').catch((e: unknown) => e)
    await vi.waitFor(() => expect(t.connectAdmin).toHaveBeenCalled())
    await t.advance(29_000)
    expect(t.engine.status().state).toBe('starting')
    await t.advance(1_250)
    const err = (await caught) as Failure
    expect(err.code).toBe('DB_START_FAILED')
    expect(err.message).toContain('within 30 seconds')
    expect(t.kill).toHaveBeenCalledWith(777)
  })

  it('bounds each hanging connect attempt and the whole wait', async () => {
    const t = setup()
    t.setConnect(() => never())
    t.kill.mockImplementation(async () => t.children[0].exit(1))
    const caught = t.engine.hold('a').catch((e: unknown) => e)
    await vi.waitFor(() => expect(t.connectAdmin).toHaveBeenCalled())
    await t.advance(3_250)
    await vi.waitFor(() => expect(t.connectAdmin).toHaveBeenCalledTimes(2))
    await t.advance(30_000)
    const err = (await caught) as Failure
    expect(err.code).toBe('DB_START_FAILED')
    expect(err.message).toContain('within 30 seconds')
    expect(t.connectAdmin.mock.calls.length).toBeLessThanOrEqual(11)
  })
})

describe('DbEngine ports and leftovers', () => {
  it('falls back to the next free port and persists it', async () => {
    const t = setup({ busy: [3306, 3307] })
    await t.engine.hold('a')
    expect(t.registry.setPort).toHaveBeenCalledWith(3308)
    expect(t.engine.port()).toBe(3308)
  })

  it('keeps a free saved port without rewriting it', async () => {
    const t = setup({ savedPort: 3310 })
    await t.engine.hold('a')
    expect(t.engine.port()).toBe(3310)
    expect(t.registry.setPort).not.toHaveBeenCalled()
  })

  it('moves off a saved port held by something that is not our engine, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup({ savedPort: 3306, busy: [3306] })
    t.setConnect(async (port) => {
      if (port === 3306) throw new Error('Access denied')
      return t.makeConn()
    })
    await t.engine.hold('a')
    expect(t.engine.port()).toBe(3307)
    expect(t.registry.setPort).toHaveBeenCalledWith(3307)
    expect(warn).toHaveBeenCalledWith('[db] port 3306 is in use, so the engine moved to 3307')
    expect(t.engine.status()).toEqual({
      state: 'running',
      port: 3307,
      message: 'The database port changed to 3307. Update your plugin configs.'
    })
  })

  it('says nothing about the port when it is first picked or kept', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const first = setup({ busy: [3306] })
    await first.engine.hold('a')
    expect(first.engine.status()).toEqual({ state: 'running', port: 3307 })
    const kept = setup({ savedPort: 3310 })
    await kept.engine.hold('a')
    expect(kept.engine.status()).toEqual({ state: 'running', port: 3310 })
    expect(warn).not.toHaveBeenCalled()
  })

  it('shuts down a leftover engine on the saved port and reuses the port', async () => {
    const t = setup({ dataExists: true, savedPort: 3306, busy: [3306] })
    await mkdir(t.dataDir, { recursive: true })
    const orphan = t.makeConn()
    orphan.query = vi.fn(async (sql: string) => {
      if (sql === 'SHUTDOWN') setImmediate(() => t.busy.delete(3306))
      return []
    })
    let first = true
    t.setConnect(async () => {
      if (first) {
        first = false
        return orphan
      }
      return t.makeConn()
    })
    const pending = t.engine.hold('a')
    await vi.waitFor(() => expect(orphan.query).toHaveBeenCalledWith('SHUTDOWN'))
    await t.advance(250)
    await pending
    expect(t.connectAdmin.mock.calls[0]).toEqual([3306, 'saved-root'])
    expect(orphan.end).toHaveBeenCalled()
    expect(t.engine.port()).toBe(3306)
    expect(t.registry.setPort).not.toHaveBeenCalled()
  })

  it('moves on within the bound when a leftover engine never answers SHUTDOWN', async () => {
    const t = setup({ dataExists: true, savedPort: 3306, busy: [3306] })
    await mkdir(t.dataDir, { recursive: true })
    const orphan = t.makeConn()
    orphan.query = vi.fn(() => never<unknown[]>())
    let first = true
    t.setConnect(async () => {
      if (first) {
        first = false
        return orphan
      }
      return t.makeConn()
    })
    let held = false
    const pending = t.engine.hold('a').then((r) => {
      held = true
      return r
    })
    await vi.waitFor(() => expect(orphan.query).toHaveBeenCalledWith('SHUTDOWN'))
    await t.advance(STOP_KILL_MS - 250)
    expect(held).toBe(false)
    await t.advance(500)
    await vi.waitFor(() => expect(held).toBe(true))
    await pending
    expect(t.engine.port()).toBe(3307)
    expect(t.registry.setPort).toHaveBeenCalledWith(3307)
  })

  it('shutdown returns promptly while a leftover engine is being stopped', async () => {
    const t = setup({ dataExists: true, savedPort: 3306, busy: [3306] })
    await mkdir(t.dataDir, { recursive: true })
    const orphan = t.makeConn()
    orphan.query = vi.fn(() => never<unknown[]>())
    t.setConnect(async () => orphan)
    const caught = t.engine.hold('a').catch((e: unknown) => e)
    await vi.waitFor(() => expect(orphan.query).toHaveBeenCalledWith('SHUTDOWN'))
    let done = false
    const stopped = t.engine.shutdown().then(() => {
      done = true
    })
    await t.advance(0)
    expect(await caught).toMatchObject({
      code: 'DB_START_FAILED',
      message: 'Blockhost is closing.'
    })
    await stopped
    expect(done).toBe(true)
    expect(t.spawn).not.toHaveBeenCalled()
  })

  it('shutdown returns promptly while connecting to a leftover engine hangs', async () => {
    const t = setup({ dataExists: true, savedPort: 3306, busy: [3306] })
    await mkdir(t.dataDir, { recursive: true })
    t.setConnect(() => never())
    const caught = t.engine.hold('a').catch((e: unknown) => e)
    await vi.waitFor(() => expect(t.connectAdmin).toHaveBeenCalled())
    await t.engine.shutdown()
    expect(await caught).toMatchObject({ message: 'Blockhost is closing.' })
    expect(t.spawn).not.toHaveBeenCalled()
  })

  it('kills a leftover mariadbd before setting an unreachable data directory aside', async () => {
    const t = setup()
    await mkdir(join(t.dataDir, 'mysql'), { recursive: true })
    await writeFile(join(t.dataDir, 'PC.pid'), '4321')
    t.isMariaDbProcess.mockResolvedValue(true)
    let dataDirAtKill: boolean | null = null
    t.kill.mockImplementation(async () => {
      dataDirAtKill = await pathExists(join(t.dataDir, 'mysql'))
    })
    await t.engine.hold('a')
    expect(t.kill).toHaveBeenCalledWith(4321)
    expect(dataDirAtKill).toBe(true)
    expect((await readdir(join(base, 'mariadb'))).sort()).toEqual(['data', 'data.orphaned-0'])
  })

  it('kills a leftover mariadbd named in a pid file', async () => {
    const t = setup({ dataExists: true })
    await mkdir(t.dataDir, { recursive: true })
    await writeFile(join(t.dataDir, 'PC.pid'), '4321\n')
    t.isMariaDbProcess.mockResolvedValue(true)
    await t.engine.hold('a')
    expect(t.isMariaDbProcess).toHaveBeenCalledWith(4321)
    expect(t.kill).toHaveBeenCalledWith(4321)
    expect(await pathExists(join(t.dataDir, 'PC.pid'))).toBe(false)
  })

  it('leaves a reused pid alone', async () => {
    const t = setup({ dataExists: true })
    await mkdir(t.dataDir, { recursive: true })
    await writeFile(join(t.dataDir, 'PC.pid'), '4321')
    await t.engine.hold('a')
    expect(t.kill).not.toHaveBeenCalled()
    expect(await pathExists(join(t.dataDir, 'PC.pid'))).toBe(false)
  })

  it('fails when no port in 3306..3399 is free', async () => {
    const all = Array.from({ length: 94 }, (_, i) => 3306 + i)
    const t = setup({ busy: all })
    t.setConnect(async () => {
      throw new Error('nope')
    })
    const err = (await t.engine.hold('a').catch((e: unknown) => e)) as Failure
    expect(err.code).toBe('DB_START_FAILED')
    expect(t.spawn).not.toHaveBeenCalled()
  })
})

describe('DbEngine stopping', () => {
  it('stops 60 s after the last hold is released, passing through stopping', async () => {
    const t = setup()
    const a = await t.engine.hold('a')
    const b = await t.engine.hold('b')
    a()
    await t.advance(IDLE_STOP_MS * 2)
    expect(t.queries).toEqual([])

    b()
    b() // releasing twice is harmless
    await t.advance(IDLE_STOP_MS - 1)
    expect(t.queries).toEqual([])
    await t.advance(1)
    expect(t.queries).toEqual(['SHUTDOWN'])
    expect(t.statuses.slice(-2)).toEqual([{ state: 'stopping' }, { state: 'stopped' }])
    expect(t.engine.port()).toBeNull()
    expect(t.kill).not.toHaveBeenCalled()
    expect(t.conns.every((c) => (c.end as ReturnType<typeof vi.fn>).mock.calls.length > 0)).toBe(
      true
    )
  })

  it('reports no port while stopping', async () => {
    const t = setup({ exitOnShutdown: false })
    ;(await t.engine.hold('a'))()
    await t.advance(IDLE_STOP_MS)
    expect(t.engine.status()).toEqual({ state: 'stopping' })
    expect(t.engine.port()).toBeNull()
  })

  it('cancels the idle stop when a hold arrives during the grace', async () => {
    const t = setup()
    ;(await t.engine.hold('a'))()
    await t.advance(IDLE_STOP_MS - 1000)
    const again = await t.engine.hold('b')
    await t.advance(IDLE_STOP_MS * 2)
    expect(t.queries).toEqual([])
    expect(t.engine.status().state).toBe('running')
    expect(t.spawn).toHaveBeenCalledTimes(1)
    again()
  })

  it('waits for a stop in progress, then starts again', async () => {
    const t = setup({ exitOnShutdown: false })
    ;(await t.engine.hold('a'))()
    await t.advance(IDLE_STOP_MS)
    expect(t.queries).toEqual(['SHUTDOWN'])

    let held = false
    const pending = t.engine.hold('b').then((r) => {
      held = true
      return r
    })
    await t.advance(0)
    expect(held).toBe(false)

    t.children[0].exit(0)
    const release = await pending
    expect(t.spawn).toHaveBeenCalledTimes(2)
    expect(t.engine.status()).toEqual({ state: 'running', port: 3306 })
    release()
  })

  it('kills 10 s after stopping begins even if connecting for SHUTDOWN hangs', async () => {
    const t = setup()
    await t.engine.hold('a')
    t.setConnect(() => never())
    t.kill.mockImplementation(async () => t.children[0].exit(1))
    let done = false
    const pending = t.engine.shutdown().then(() => {
      done = true
    })
    await t.advance(STOP_KILL_MS - 1)
    expect(t.kill).not.toHaveBeenCalled()
    await t.advance(1)
    await pending
    expect(done).toBe(true)
    expect(t.kill).toHaveBeenCalledWith(777)
    expect(t.engine.status()).toEqual({ state: 'stopped' })
  })

  it('shutdown sends SHUTDOWN and kills after 10 s if the engine does not exit', async () => {
    const t = setup({ exitOnShutdown: false })
    await t.engine.hold('a')
    const pending = t.engine.shutdown()
    await t.advance(STOP_KILL_MS - 1)
    expect(t.queries).toEqual(['SHUTDOWN'])
    expect(t.kill).not.toHaveBeenCalled()
    t.kill.mockImplementation(async () => t.children[0].exit(1))
    await t.advance(1)
    await pending
    expect(t.kill).toHaveBeenCalledWith(777)
    expect(t.engine.status()).toEqual({ state: 'stopped' })
  })

  it('warns when a killed engine still has not exited after 10 s', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup({ exitOnShutdown: false })
    await t.engine.hold('a')
    const pending = t.engine.shutdown()
    await t.advance(STOP_KILL_MS * 2)
    await pending
    expect(t.kill).toHaveBeenCalledWith(777)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('777'))
    expect(t.engine.status()).toEqual({ state: 'stopped' })
  })

  it('reopen lets the engine start again after a shutdown', async () => {
    const t = setup()
    await t.engine.shutdown()
    await expect(t.engine.hold('a')).rejects.toMatchObject({ code: 'DB_START_FAILED' })
    t.engine.reopen()
    const release = await t.engine.hold('b')
    expect(t.engine.status()).toEqual({ state: 'running', port: 3306 })
    // A later shutdown still abandons work and stops the engine.
    release()
    await t.engine.shutdown()
    expect(t.engine.status()).toEqual({ state: 'stopped' })
    await expect(t.engine.hold('c')).rejects.toMatchObject({ code: 'DB_START_FAILED' })
  })

  it('reopen is a no-op when the engine is not closing', async () => {
    const t = setup()
    t.engine.reopen()
    const release = await t.engine.hold('a')
    expect(t.engine.status().state).toBe('running')
    release()
  })

  it('a second shutdown after reopen abandons a hanging download', async () => {
    const t = setup({ installed: false })
    await t.engine.shutdown()
    t.engine.reopen()
    t.binary.ensure.mockImplementation(() => never())
    const caught = t.engine.hold('a').catch((e: unknown) => e)
    await vi.waitFor(() => expect(t.binary.ensure).toHaveBeenCalled())
    await t.engine.shutdown()
    expect(await caught).toMatchObject({
      code: 'DB_START_FAILED',
      message: 'Blockhost is closing.'
    })
  })

  it('shutdown is a no-op when the engine is not running', async () => {
    const t = setup()
    await t.engine.shutdown()
    expect(t.connectAdmin).not.toHaveBeenCalled()
    expect(t.statuses).toEqual([])
  })

  it('shutdown abandons a start that is still downloading', async () => {
    const t = setup({ installed: false })
    t.binary.ensure.mockImplementation(() => never())
    const caught = t.engine.hold('a').catch((e: unknown) => e)
    await vi.waitFor(() => expect(t.binary.ensure).toHaveBeenCalled())
    await t.engine.shutdown()
    const err = (await caught) as Failure
    expect(err).toMatchObject({ code: 'DB_START_FAILED', message: 'Blockhost is closing.' })
    expect(t.spawn).not.toHaveBeenCalled()
    expect(t.engine.status()).toEqual({ state: 'stopped' })
  })

  it('shutdown abandons a start that is waiting for readiness', async () => {
    const t = setup()
    t.setConnect(() => never())
    t.kill.mockImplementation(async () => t.children[0].exit(1))
    const caught = t.engine.hold('a').catch((e: unknown) => e)
    await vi.waitFor(() => expect(t.connectAdmin).toHaveBeenCalled())
    const stopped = t.engine.shutdown()
    await t.advance(0)
    const err = (await caught) as Failure
    expect(err).toMatchObject({ code: 'DB_START_FAILED', message: 'Blockhost is closing.' })
    await stopped
    expect(t.kill).toHaveBeenCalledWith(777)
  })

  it('refuses new holds after shutdown', async () => {
    const t = setup()
    await t.engine.shutdown()
    const err = (await t.engine.hold('a').catch((e: unknown) => e)) as Failure
    expect(err).toMatchObject({ code: 'DB_START_FAILED', message: 'Blockhost is closing.' })
    expect(t.spawn).not.toHaveBeenCalled()
  })

  it('reports an error and drops the connection when the engine exits unexpectedly', async () => {
    const t = setup()
    const release = await t.engine.hold('a')
    await t.engine.admin(async (c) => c.query('SELECT 1'))
    const adminConn = t.conns[1]
    t.children[0].exit(3)
    await t.advance(0)
    expect(t.engine.status()).toEqual({
      state: 'error',
      message: 'The database engine stopped unexpectedly.'
    })
    expect(t.engine.port()).toBeNull()
    expect(adminConn.end).toHaveBeenCalled()

    // The next use starts it again.
    await t.engine.admin(async (c) => c.query('SELECT 1'))
    expect(t.spawn).toHaveBeenCalledTimes(2)
    release()
  })
})

describe('DbEngine admin', () => {
  it('holds the engine while the callback runs', async () => {
    const t = setup()
    const result = await t.engine.admin(async (c) => {
      await c.query('SELECT 1')
      return 'ok'
    })
    expect(result).toBe('ok')
    expect(t.queries).toEqual(['SELECT 1'])
    await t.advance(IDLE_STOP_MS)
    expect(t.queries).toEqual(['SELECT 1', 'SHUTDOWN'])
    expect(t.engine.status().state).toBe('stopped')
  })

  it('shares one in-flight connect between concurrent calls', async () => {
    const t = setup()
    await t.engine.hold('keep')
    const before = t.connectAdmin.mock.calls.length
    await Promise.all([
      t.engine.admin(async (c) => c.query('SELECT 1')),
      t.engine.admin(async (c) => c.query('SELECT 2')),
      t.engine.admin(async (c) => c.query('SELECT 3'))
    ])
    expect(t.connectAdmin.mock.calls.length - before).toBe(1)
    await t.engine.admin(async (c) => c.query('SELECT 4'))
    expect(t.connectAdmin.mock.calls.length - before).toBe(1)
  })
})

describe('DbEngine dropped connections', () => {
  const dropped = (): AppError => new AppError('DB_DISCONNECTED', 'The connection was lost')

  it('reconnects once and retries when the admin connection drops', async () => {
    const t = setup()
    await t.engine.hold('keep')
    await t.engine.admin(async (c) => c.query('SELECT 0'))
    const stale = t.conns.at(-1) as AdminConnection
    const before = t.connectAdmin.mock.calls.length
    let calls = 0
    const result = await t.engine.admin(async (c) => {
      calls++
      if (c === stale) throw dropped()
      await c.query('SELECT 1')
      return 'ok'
    })
    expect(result).toBe('ok')
    expect(calls).toBe(2)
    expect(t.connectAdmin.mock.calls.length - before).toBe(1)
    expect(stale.end).toHaveBeenCalled()
    // The fresh connection is cached for later calls.
    await t.engine.admin(async (c) => c.query('SELECT 2'))
    expect(t.connectAdmin.mock.calls.length - before).toBe(1)
  })

  it('rethrows when the retry drops too', async () => {
    const t = setup()
    await t.engine.hold('keep')
    let calls = 0
    const err = await t.engine
      .admin(async () => {
        calls++
        throw dropped()
      })
      .catch((e: unknown) => e)
    expect(err).toMatchObject({ code: 'DB_DISCONNECTED' })
    expect(calls).toBe(2)
  })

  it('does not retry other errors', async () => {
    const t = setup()
    await t.engine.hold('keep')
    let calls = 0
    const err = await t.engine
      .admin(async () => {
        calls++
        throw new AppError('DB_QUERY', 'bad')
      })
      .catch((e: unknown) => e)
    expect(err).toMatchObject({ code: 'DB_QUERY' })
    expect(calls).toBe(1)
  })

  it('bounds the reconnect to 3 s', async () => {
    const t = setup()
    await t.engine.hold('keep')
    await t.engine.admin(async (c) => c.query('SELECT 0'))
    t.setConnect(() => new Promise<AdminConnection>(() => {}))
    let calls = 0
    const caught = t.engine
      .admin(async () => {
        calls++
        throw dropped()
      })
      .catch((e: unknown) => e)
    await t.advance(2_999)
    let settled = false
    void caught.then(() => (settled = true))
    await t.advance(0)
    expect(settled).toBe(false)
    await t.advance(1)
    expect(await caught).toMatchObject({ code: 'DB_START_FAILED' })
    expect(calls).toBe(1)
  })

  it('clears the cached connection on exit even when closing it fails', async () => {
    const t = setup()
    const release = await t.engine.hold('keep')
    await t.engine.admin(async (c) => c.query('SELECT 0'))
    const cached = t.conns.at(-1) as AdminConnection
    cached.end = vi.fn(() => Promise.reject(new Error('socket closed')))
    t.children[0].exit(1)
    await t.advance(0)
    expect(cached.end).toHaveBeenCalled()
    expect(t.engine.status().state).toBe('error')

    await t.engine.admin(async (c) => {
      expect(c).not.toBe(cached)
      return c.query('SELECT 1')
    })
    release()
  })

  it('stops cleanly when the cached connection throws on close', async () => {
    const t = setup()
    await t.engine.admin(async (c) => c.query('SELECT 0'))
    const cached = t.conns.at(-1) as AdminConnection
    cached.end = vi.fn(() => {
      throw new Error('already closed')
    })
    await t.advance(IDLE_STOP_MS)
    expect(t.queries).toEqual(['SELECT 0', 'SHUTDOWN'])
    expect(cached.end).toHaveBeenCalled()
    expect(t.engine.status()).toEqual({ state: 'stopped' })

    // A new start gets a new connection.
    await t.engine.admin(async (c) => {
      expect(c).not.toBe(cached)
      return c.query('SELECT 1')
    })
  })
})

describe('DbEngine retry', () => {
  const ALL_PORTS = Array.from({ length: 94 }, (_, i) => 3306 + i)

  it('starts the engine again after a failed start, then lets it idle', async () => {
    const t = setup({ busy: ALL_PORTS })
    await t.engine.hold('a').catch(() => {})
    expect(t.engine.status().state).toBe('error')

    t.busy.clear()
    expect(await t.engine.retry()).toEqual({ state: 'running', port: 3306 })
    expect(t.spawn).toHaveBeenCalledTimes(1)
    await t.advance(IDLE_STOP_MS)
    expect(t.engine.status()).toEqual({ state: 'stopped' })
  })

  it('resolves with the error when the engine still cannot start', async () => {
    const t = setup({ busy: ALL_PORTS })
    await t.engine.hold('a').catch(() => {})
    const s = await t.engine.retry()
    expect(s.state).toBe('error')
    expect(s.message).toContain('no free port')
  })

  it('does nothing while the engine is running, or stopped with nothing holding it', async () => {
    const t = setup()
    expect(await t.engine.retry()).toEqual({ state: 'stopped' })
    expect(t.spawn).not.toHaveBeenCalled()
    const release = await t.engine.hold('a')
    expect(await t.engine.retry()).toEqual({ state: 'running', port: 3306 })
    expect(t.spawn).toHaveBeenCalledTimes(1)
    release()
  })

  it('restarts once, 5 s after an unexpected exit, while something holds it', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const t = setup()
    const release = await t.engine.hold('server')
    t.children[0].exit(3)
    await t.advance(AUTO_RESTART_MS - 1)
    expect(t.engine.status().state).toBe('error')
    expect(t.spawn).toHaveBeenCalledTimes(1)

    await t.advance(1)
    await vi.waitFor(() => expect(t.engine.status()).toEqual({ state: 'running', port: 3306 }))
    expect(t.spawn).toHaveBeenCalledTimes(2)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('restarting the database engine'))
    // The server's hold still keeps it up.
    await t.advance(IDLE_STOP_MS)
    expect(t.engine.status().state).toBe('running')
    release()
  })

  it('stays in error when the automatic restart fails', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup()
    const release = await t.engine.hold('server')
    t.children[0].exit(3)
    await t.advance(0)
    t.binary.isInstalled.mockRejectedValue(new Error('disk gone'))
    await t.advance(AUTO_RESTART_MS)
    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('did not restart'))
    )
    await t.advance(AUTO_RESTART_MS * 4)
    expect(t.engine.status().state).toBe('error')
    expect(t.spawn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledTimes(1)
    release()
  })

  it('does not restart an engine nothing holds, or one that is closing', async () => {
    const idle = setup()
    ;(await idle.engine.hold('a'))()
    idle.children[0].exit(3)
    await idle.advance(AUTO_RESTART_MS * 2)
    expect(idle.engine.status().state).toBe('error')
    expect(idle.spawn).toHaveBeenCalledTimes(1)

    const closing = setup()
    await closing.engine.hold('a')
    closing.children[0].exit(3)
    await closing.advance(0)
    await closing.engine.shutdown()
    await closing.advance(AUTO_RESTART_MS * 2)
    expect(closing.spawn).toHaveBeenCalledTimes(1)
  })
})

describe('DbEngine misc', () => {
  it('refresh reports not-installed until the binary exists', async () => {
    const t = setup({ installed: false })
    expect(await t.engine.refresh()).toEqual({ state: 'not-installed' })
  })

  it('reasonFrom prefers [ERROR] lines over other error mentions', () => {
    const out = [
      '[Note] InnoDB: error log is enabled',
      '[ERROR] Can not bind',
      '[Note] Plugin errors: none'
    ].join('\n')
    expect(reasonFrom(out, 'x')).toBe('[ERROR] Can not bind')
    expect(reasonFrom('a\nSome error here\nlast', 'x')).toBe('Some error here')
    expect(reasonFrom('a\nlast', 'x')).toBe('last')
    expect(reasonFrom('', 'fallback')).toBe('fallback')
  })
})

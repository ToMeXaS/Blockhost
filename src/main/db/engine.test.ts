import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DbEngineStatus } from '../../shared/types'
import type { ChildLike } from '../servers/process'
import { DbEngine, IDLE_STOP_MS, STOP_KILL_MS, type AdminConnection } from './engine'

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

let base: string

beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'bh-engine-'))
})

afterEach(async () => {
  await rm(base, { recursive: true, force: true })
})

function setup(
  opts: {
    installed?: boolean
    dataExists?: boolean
    savedPort?: number
    busy?: number[]
    exitOnShutdown?: boolean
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
  let connectImpl: (port: number, password: string) => Promise<AdminConnection> = async () => conn
  const conn: AdminConnection = {
    query: vi.fn(async (sql: string) => {
      queries.push(sql)
      if (sql === 'SHUTDOWN' && (opts.exitOnShutdown ?? true)) {
        setImmediate(() => children.at(-1)?.exit(0))
      }
      return []
    }),
    end: vi.fn(async () => {})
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
    })
  }
  const run = vi.fn(async (_exe: string, _args: string[]) => {
    await mkdir(dataDir, { recursive: true })
    return { code: 0, output: '' }
  })
  const spawn = vi.fn((_cmd: string, _args: string[], _cwd: string) => {
    const child = new FakeChild()
    children.push(child)
    return child as unknown as ChildLike
  })
  const kill = vi.fn(async (_pid: number) => {})
  const connectAdmin = vi.fn((port: number, password: string) => connectImpl(port, password))

  const engine = new DbEngine({
    binary: binary as never,
    registry,
    dataDir,
    spawn,
    kill,
    run,
    isPortFree: async (p) => !busy.has(p),
    connectAdmin,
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
    conn,
    queries,
    advance,
    setConnect: (fn: typeof connectImpl) => (connectImpl = fn),
    rootPassword: () => rootPassword
  }
}

describe('DbEngine', () => {
  it('installs, initialises and starts on first hold', async () => {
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
    expect(t.run).toHaveBeenCalledWith('C:/mdb/bin/mariadb-install-db.exe', [
      `--datadir=${t.dataDir}`,
      `--password=${password}`
    ])

    expect(t.registry.setPort).toHaveBeenCalledWith(3306)
    expect(t.spawn).toHaveBeenCalledWith(
      'C:/mdb/bin/mariadbd.exe',
      [`--datadir=${t.dataDir}`, '--port=3306', '--bind-address=127.0.0.1', '--console'],
      t.dataDir
    )
    expect(t.connectAdmin).toHaveBeenCalledWith(3306, password)
    expect(t.statuses.slice(-2)).toEqual([
      { state: 'starting', port: 3306 },
      { state: 'running', port: 3306 }
    ])
    expect(t.engine.status()).toEqual({ state: 'running', port: 3306 })
    expect(t.engine.port()).toBe(3306)
    release()
  })

  it('never puts the root password in an emitted status', async () => {
    const t = setup({ installed: false })
    await t.engine.hold('test')
    const password = t.rootPassword() as string
    expect(JSON.stringify(t.statuses)).not.toContain(password)
  })

  it('skips initialisation when the data directory exists', async () => {
    const t = setup({ dataExists: true })
    await mkdir(t.dataDir, { recursive: true })
    await t.engine.hold('test')
    expect(t.run).not.toHaveBeenCalled()
    expect(t.registry.setRootPassword).not.toHaveBeenCalled()
    expect(t.connectAdmin).toHaveBeenCalledWith(3306, 'saved-root')
  })

  it('reuses the running engine for a second hold', async () => {
    const t = setup()
    const [a, b] = await Promise.all([t.engine.hold('a'), t.engine.hold('b')])
    await t.engine.hold('c')
    expect(t.spawn).toHaveBeenCalledTimes(1)
    a()
    b()
  })

  it('stops 60 s after the last hold is released', async () => {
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
    expect(t.engine.status()).toEqual({ state: 'stopped' })
    expect(t.engine.port()).toBeNull()
    expect(t.kill).not.toHaveBeenCalled()
    expect(t.conn.end).toHaveBeenCalled()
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

  it('reports DB_START_FAILED and an error state when the engine exits during startup', async () => {
    const t = setup()
    t.setConnect(async () => {
      throw new Error('ECONNREFUSED')
    })
    const pending = t.engine.hold('a')
    const caught = pending.catch((e: unknown) => e)
    await vi.waitFor(() => expect(t.connectAdmin).toHaveBeenCalled())
    t.children[0].stderr.write('2026-12-16 [ERROR] Do you already have another server running?\n')
    t.children[0].stderr.write('2026-12-16 [Note] Aborting\n')
    await t.advance(0)
    t.children[0].exit(1)
    await t.advance(250)

    const err = (await caught) as { code: string; message: string }
    expect(err.code).toBe('DB_START_FAILED')
    expect(err.message).toBe(
      'The database engine could not start: 2026-12-16 [ERROR] Do you already have another server running?'
    )
    expect(t.engine.status()).toEqual({ state: 'error', message: err.message })
    expect(t.engine.port()).toBeNull()
  })

  it('gives up after 30 s without a connection and kills the engine', async () => {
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
    const err = (await caught) as { code: string; message: string }
    expect(err.code).toBe('DB_START_FAILED')
    expect(err.message).toContain('within 30 seconds')
    expect(t.kill).toHaveBeenCalledWith(777)
  })

  it('removes a half-made data directory when initialisation fails', async () => {
    const t = setup()
    t.run.mockImplementation(async () => {
      await mkdir(t.dataDir, { recursive: true })
      return { code: 1, output: 'Some note\nERROR: could not create database\n' }
    })
    const err = (await t.engine.hold('a').catch((e: unknown) => e)) as {
      code: string
      message: string
    }
    expect(err.code).toBe('DB_START_FAILED')
    expect(err.message).toBe(
      'The database engine could not start: ERROR: could not create database'
    )
    const { pathExists } = await import('../util/fs')
    expect(await pathExists(t.dataDir)).toBe(false)
    expect(t.spawn).not.toHaveBeenCalled()
  })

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

  it('moves off a saved port that is now busy', async () => {
    const t = setup({ savedPort: 3306, busy: [3306] })
    await t.engine.hold('a')
    expect(t.engine.port()).toBe(3307)
    expect(t.registry.setPort).toHaveBeenCalledWith(3307)
  })

  it('fails when no port in 3306..3399 is free', async () => {
    const all = Array.from({ length: 94 }, (_, i) => 3306 + i)
    const t = setup({ busy: all })
    const err = (await t.engine.hold('a').catch((e: unknown) => e)) as { code: string }
    expect(err.code).toBe('DB_START_FAILED')
    expect(t.spawn).not.toHaveBeenCalled()
  })

  it('shutdown sends SHUTDOWN and kills after 10 s if the engine does not exit', async () => {
    const t = setup({ exitOnShutdown: false })
    await t.engine.hold('a')
    let done = false
    const pending = t.engine.shutdown().then(() => {
      done = true
    })
    await t.advance(STOP_KILL_MS - 1)
    expect(t.queries).toEqual(['SHUTDOWN'])
    expect(t.kill).not.toHaveBeenCalled()
    t.kill.mockImplementation(async () => t.children[0].exit(1))
    await t.advance(1)
    await pending
    expect(done).toBe(true)
    expect(t.kill).toHaveBeenCalledWith(777)
    expect(t.engine.status()).toEqual({ state: 'stopped' })
  })

  it('shutdown is a no-op when the engine is not running', async () => {
    const t = setup()
    await t.engine.shutdown()
    expect(t.connectAdmin).not.toHaveBeenCalled()
    expect(t.statuses).toEqual([])
  })

  it('reports stopped and drops the connection when the engine exits unexpectedly', async () => {
    const t = setup()
    const release = await t.engine.hold('a')
    t.children[0].exit(3)
    await t.advance(0)
    expect(t.engine.status()).toEqual({
      state: 'stopped',
      message: 'The database engine stopped unexpectedly (exit code 3)'
    })
    expect(t.engine.port()).toBeNull()
    expect(t.conn.end).toHaveBeenCalled()

    // The next use starts it again.
    await t.engine.admin(async (c) => c.query('SELECT 1'))
    expect(t.spawn).toHaveBeenCalledTimes(2)
    release()
  })

  it('admin holds the engine while the callback runs', async () => {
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

  it('refresh reports not-installed until the binary exists', async () => {
    const t = setup({ installed: false })
    expect(await t.engine.refresh()).toEqual({ state: 'not-installed' })
  })
})

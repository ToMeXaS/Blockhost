import { EventEmitter } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { tempDir } from '../test-utils'
import { type DumpDeps, type ToolProcess, dumpDatabase, importDatabase } from './dump'

interface FakeRun {
  exe: string
  args: string[]
  env: NodeJS.ProcessEnv | undefined
  windowsHide: boolean | undefined
  stdin: string
}

/** A spawn stand-in: writes `output` to stdout, collects stdin, then exits with `code`. */
function fakeSpawn(opts: { code?: number; output?: string; fail?: Error } = {}) {
  const runs: FakeRun[] = []
  const spawn = vi.fn(
    (
      exe: string,
      args: string[],
      o: { env?: NodeJS.ProcessEnv; windowsHide?: boolean; stdio?: string[] }
    ) => {
      const proc = new EventEmitter() as EventEmitter & ToolProcess
      const stdout = new PassThrough()
      const stderr = new PassThrough()
      const stdin = new PassThrough()
      const run: FakeRun = { exe, args, env: o.env, windowsHide: o.windowsHide, stdin: '' }
      runs.push(run)
      Object.assign(proc, { stdout, stderr, stdin, kill: vi.fn(() => true) })
      const chunks: Buffer[] = []
      stdin.on('data', (c: Buffer) => chunks.push(c))
      setImmediate(() => {
        if (opts.fail) {
          proc.emit('error', opts.fail)
          return
        }
        stderr.end('some warning\n')
        stdout.end(opts.output ?? '')
        let closed = false
        const finish = (): void => {
          if (closed) return
          closed = true
          run.stdin = Buffer.concat(chunks).toString('utf8')
          proc.emit('close', opts.code ?? 0)
        }
        if (o.stdio?.[0] === 'ignore' || stdin.writableFinished) finish()
        else stdin.on('finish', () => setImmediate(finish))
        // A tool that exits without reading all of its input.
        if (opts.code) setImmediate(finish)
      })
      return proc
    }
  )
  return { spawn, runs }
}

function deps(spawn: DumpDeps['spawn'], port: number | null = 3307) {
  const release = vi.fn()
  const engine = { hold: vi.fn(async () => release), port: vi.fn(() => port) }
  const binary = { exe: vi.fn((name: string) => `C:\\mariadb\\bin\\${name}.exe`) }
  const d: DumpDeps = { engine, binary, rootPassword: () => 'r00t-secret', spawn }
  return { d, engine, release, binary }
}

describe('dumpDatabase', () => {
  it('runs mariadb-dump with the password in the environment and writes the file', async () => {
    const { spawn, runs } = fakeSpawn({ output: 'CREATE TABLE t (id int);\n' })
    const { d, engine, release } = deps(spawn)
    const file = join(await tempDir(), 'srv_main.sql')

    await dumpDatabase(d, 'srv_main', file)

    expect(await readFile(file, 'utf8')).toBe('CREATE TABLE t (id int);\n')
    expect(runs[0]).toMatchObject({
      exe: 'C:\\mariadb\\bin\\mariadb-dump.exe',
      args: [
        '--no-defaults',
        '--host=127.0.0.1',
        '--port=3307',
        '--user=root',
        '--single-transaction',
        '--routines',
        '--triggers',
        'srv_main'
      ],
      windowsHide: true
    })
    expect(runs[0].env?.MYSQL_PWD).toBe('r00t-secret')
    expect(runs[0].args.join(' ')).not.toContain('r00t-secret')
    expect(engine.hold).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('fails with the exit code and no secrets, and still releases the engine', async () => {
    const { spawn } = fakeSpawn({ code: 2 })
    const { d, release } = deps(spawn)
    const err = await dumpDatabase(d, 'srv_main', join(await tempDir(), 'x.sql')).catch((e) => e)
    expect(err).toMatchObject({ code: 'DB_DUMP_FAILED' })
    expect(err.message).toContain('2')
    expect(err.message).not.toContain('r00t-secret')
    expect(err.message).not.toContain('--user')
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('fails generically when the tool cannot start', async () => {
    const { spawn } = fakeSpawn({ fail: new Error('spawn C:\\x --user=root ENOENT') })
    const { d, release } = deps(spawn)
    const err = await dumpDatabase(d, 'srv_main', join(await tempDir(), 'x.sql')).catch((e) => e)
    expect(err).toMatchObject({ code: 'DB_DUMP_FAILED' })
    expect(err.message).not.toContain('--user')
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('rejects names that are not database identifiers without starting anything', async () => {
    const { spawn } = fakeSpawn()
    const { d, engine } = deps(spawn)
    await expect(dumpDatabase(d, '--all-databases', 'x.sql')).rejects.toMatchObject({
      code: 'DB_BAD_NAME'
    })
    expect(engine.hold).not.toHaveBeenCalled()
    expect(spawn).not.toHaveBeenCalled()
  })

  it('fails when the engine has no port', async () => {
    const { spawn } = fakeSpawn()
    const { d, release } = deps(spawn, null)
    await expect(dumpDatabase(d, 'srv_main', 'x.sql')).rejects.toMatchObject({
      code: 'DB_DUMP_FAILED'
    })
    expect(spawn).not.toHaveBeenCalled()
    expect(release).toHaveBeenCalledTimes(1)
  })
})

describe('importDatabase', () => {
  it('streams the file into the mariadb client', async () => {
    const { spawn, runs } = fakeSpawn()
    const { d, release } = deps(spawn)
    const file = join(await tempDir(), 'srv_main.sql')
    await writeFile(file, 'INSERT INTO t VALUES (1);\n')

    await importDatabase(d, 'srv_main', file)

    expect(runs[0]).toMatchObject({
      exe: 'C:\\mariadb\\bin\\mariadb.exe',
      args: ['--no-defaults', '--host=127.0.0.1', '--port=3307', '--user=root', 'srv_main'],
      windowsHide: true,
      stdin: 'INSERT INTO t VALUES (1);\n'
    })
    expect(runs[0].env?.MYSQL_PWD).toBe('r00t-secret')
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('reports the exit code when the import fails', async () => {
    const { spawn } = fakeSpawn({ code: 1 })
    const { d, release } = deps(spawn)
    const file = join(await tempDir(), 'srv_main.sql')
    await writeFile(file, 'garbage'.repeat(100_000))
    const err = await importDatabase(d, 'srv_main', file).catch((e) => e)
    expect(err).toMatchObject({ code: 'DB_IMPORT_FAILED' })
    expect(err.message).toContain('1')
    expect(err.message).not.toContain('r00t-secret')
    expect(release).toHaveBeenCalledTimes(1)
  })
})

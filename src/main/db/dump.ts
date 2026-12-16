import { spawn as nodeSpawn } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import type { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { AppError } from '../errors'
import type { MariaDbBinary } from './binary'
import type { DbEngine } from './engine'
import { quoteIdent } from './names'

/** The parts of a child process the dump and import helpers use. */
export interface ToolProcess {
  stdin: Writable | null
  stdout: Readable | null
  stderr: Readable | null
  on(event: 'error', listener: (err: Error) => void): unknown
  on(event: 'close', listener: (code: number | null) => void): unknown
  kill(): boolean
}

export type SpawnTool = (
  exe: string,
  args: string[],
  opts: {
    env: NodeJS.ProcessEnv
    windowsHide: boolean
    stdio: ['pipe' | 'ignore', 'pipe' | 'ignore', 'pipe']
  }
) => ToolProcess

export interface DumpDeps {
  engine: Pick<DbEngine, 'hold' | 'port'>
  binary: Pick<MariaDbBinary, 'exe'>
  rootPassword: () => string | null
  spawn?: SpawnTool
}

const defaultSpawn: SpawnTool = (exe, args, opts) => nodeSpawn(exe, args, opts)

type Op = 'dump' | 'import'

function failure(op: Op, db: string, code?: number | null): AppError {
  const what = op === 'dump' ? 'back up' : 'restore'
  const suffix = typeof code === 'number' ? ` (exit code ${code})` : ''
  return new AppError(
    op === 'dump' ? 'DB_DUMP_FAILED' : 'DB_IMPORT_FAILED',
    `Could not ${what} the database ${db}${suffix}.`
  )
}

/** Resolves with the exit code; a failure to start rejects with a message free of arguments. */
function exited(proc: ToolProcess, op: Op, db: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    proc.on('error', () => reject(failure(op, db)))
    proc.on('close', (code) => resolve(code))
  })
}

/**
 * Runs a MariaDB client tool against `db` as root while holding the engine. The password goes
 * through MYSQL_PWD, never the command line, and errors never include the arguments.
 */
async function withTool(
  deps: DumpDeps,
  op: Op,
  db: string,
  fn: (exe: string, args: string[], env: NodeJS.ProcessEnv) => Promise<void>
): Promise<void> {
  quoteIdent(db) // Validates the name; it is a plain identifier, so it can't look like an option.
  const release = await deps.engine.hold(op)
  try {
    const port = deps.engine.port()
    const password = deps.rootPassword()
    if (port === null || !password) throw failure(op, db)
    const exe = deps.binary.exe(op === 'dump' ? 'mariadb-dump' : 'mariadb')
    const base = ['--no-defaults', '--host=127.0.0.1', `--port=${port}`, '--user=root']
    await fn(exe, base, { ...process.env, MYSQL_PWD: password })
  } finally {
    release()
  }
}

/** Writes a dump of `db` (no CREATE DATABASE/USE, so it imports under any name) to `destFile`. */
export function dumpDatabase(deps: DumpDeps, db: string, destFile: string): Promise<void> {
  return withTool(deps, 'dump', db, async (exe, base, env) => {
    const proc = (deps.spawn ?? defaultSpawn)(
      exe,
      [...base, '--single-transaction', '--routines', '--triggers', db],
      { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    const exit = exited(proc, 'dump', db)
    proc.stderr?.resume()
    const writing = pipeline(proc.stdout!, createWriteStream(destFile)).then(
      () => null,
      (err: unknown) => {
        proc.kill()
        return err
      }
    )
    const code = await exit
    const writeErr = await writing
    if (code !== 0) throw failure('dump', db, code)
    if (writeErr) throw failure('dump', db)
  })
}

/** Feeds `srcFile` into the mariadb client connected to `db`. */
export function importDatabase(deps: DumpDeps, db: string, srcFile: string): Promise<void> {
  return withTool(deps, 'import', db, async (exe, base, env) => {
    const proc = (deps.spawn ?? defaultSpawn)(exe, [...base, db], {
      env,
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe']
    })
    const exit = exited(proc, 'import', db)
    proc.stderr?.resume()
    const feeding = pipeline(createReadStream(srcFile), proc.stdin!).then(
      () => null,
      (err: unknown) => {
        proc.kill()
        return err
      }
    )
    const code = await exit
    const feedErr = await feeding
    // A client that quits early breaks the pipe; its exit code is the useful part.
    if (code !== 0) throw failure('import', db, code)
    if (feedErr) throw failure('import', db)
  })
}

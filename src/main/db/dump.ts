import { spawn as nodeSpawn } from 'node:child_process'
import { createReadStream, createWriteStream } from 'node:fs'
import { Transform, type Readable, type Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { StringDecoder } from 'node:string_decoder'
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

const STDERR_TAIL = 2048

/** Keeps the last 2 KB of the tool's stderr, for the app log only (never the thrown error). */
function stderrTail(proc: ToolProcess): () => string {
  let tail = ''
  proc.stderr?.on('data', (chunk: Buffer | string) => {
    tail = (tail + chunk.toString()).slice(-STDERR_TAIL)
  })
  return () => tail.trim()
}

/** Waits for the tool and the stream feeding/draining it; kills the tool if the stream fails. */
async function finish(
  proc: ToolProcess,
  op: Op,
  db: string,
  tool: string,
  streaming: Promise<void>
): Promise<void> {
  const exit = exited(proc, op, db)
  const tail = stderrTail(proc)
  const streamErr = streaming.then(
    () => null,
    (err: unknown) => {
      proc.kill()
      return err
    }
  )
  let failed: AppError | null = null
  try {
    const code = await exit
    // A client that quits early breaks the pipe; its exit code is the useful part.
    if (code !== 0) failed = failure(op, db, code)
    else if (await streamErr) failed = failure(op, db)
  } catch (err) {
    failed = err as AppError
  }
  if (failed) {
    const detail = tail()
    if (detail) console.warn(`[${tool}] ${detail}`)
    throw failed
  }
}

// DEFINER=<user>@<host>, each part backticked, quoted or bare (as mariadb-dump writes them).
const DEFINER_PART = "(?:`(?:[^`]|``)*`|'(?:[^'\\\\]|\\\\.)*'|[^\\s@*/]+)"
const DEFINER_RE = new RegExp(`DEFINER\\s*=\\s*${DEFINER_PART}\\s*@\\s*${DEFINER_PART}`, 'gi')

/**
 * Points every DEFINER in a dump line (views, triggers, routines, events) at `user`@`localhost`,
 * so restored objects run as the database's own account instead of whoever created them. Data
 * lines (`INSERT INTO`) are left untouched.
 */
export function rewriteDefiners(line: string, user: string): string {
  if (line.startsWith('INSERT INTO') || !/DEFINER/i.test(line)) return line
  quoteIdent(user)
  return line.replace(DEFINER_RE, `DEFINER=\`${user}\`@\`localhost\``)
}

/** A line-by-line stream version of `rewriteDefiners`. */
export function definerRewriter(user: string): Transform {
  const decoder = new StringDecoder('utf8')
  let rest = ''
  return new Transform({
    transform(chunk: Buffer, _encoding, next) {
      const text = rest + decoder.write(chunk)
      const end = text.lastIndexOf('\n')
      if (end === -1) {
        rest = text
        return next()
      }
      rest = text.slice(end + 1)
      const lines = text.slice(0, end + 1).split('\n')
      next(null, lines.map((l) => rewriteDefiners(l, user)).join('\n'))
    },
    flush(next) {
      const text = rest + decoder.end()
      next(null, text ? rewriteDefiners(text, user) : undefined)
    }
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
    await finish(
      proc,
      'dump',
      db,
      'mariadb-dump',
      pipeline(proc.stdout!, createWriteStream(destFile))
    )
  })
}

/**
 * Feeds `srcFile` into the mariadb client connected to `db`, with every DEFINER pointed at
 * `user` (the database's own account).
 */
export function importDatabase(
  deps: DumpDeps,
  db: string,
  user: string,
  srcFile: string
): Promise<void> {
  return withTool(deps, 'import', db, async (exe, base, env) => {
    quoteIdent(user)
    const proc = (deps.spawn ?? defaultSpawn)(exe, [...base, db], {
      env,
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'pipe']
    })
    await finish(
      proc,
      'import',
      db,
      'mariadb',
      pipeline(createReadStream(srcFile), definerRewriter(user), proc.stdin!)
    )
  })
}

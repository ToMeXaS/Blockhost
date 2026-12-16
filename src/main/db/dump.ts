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

// DEFINER = <user>@<host> | CURRENT_USER[()], with any whitespace or /* comments */ around `=`.
// Each account part is backticked, quoted or bare (as mariadb-dump writes them).
const GAP = String.raw`(?:\s|/\*(?:[^*]|\*(?!/))*\*/)*`
const DEFINER_PART = String.raw`(?:${'`'}(?:[^${'`'}]|${'``'})*${'`'}|'(?:[^'\\]|\\.)*'|[^\s@*/]+)`
const DEFINER_RE = new RegExp(
  String.raw`DEFINER${GAP}=${GAP}(?:CURRENT_USER(?:\s*\(\s*\))?|${DEFINER_PART}\s*@\s*${DEFINER_PART})`,
  'gi'
)

/**
 * Turns every DEFINER in a dump line (views, triggers, routines, events) into
 * `DEFINER=CURRENT_USER`, so restored objects belong to the importing account (the database's
 * own user) instead of an account that may not exist. A convenience only: the import itself
 * runs as that restricted account, so a DEFINER this misses (for example split across lines)
 * is refused by the server rather than trusted. Data lines (`INSERT INTO`, as mariadb-dump
 * writes them) are left exactly as they are, so row values are never altered.
 */
export function rewriteDefiners(line: string): string {
  if (!/DEFINER/i.test(line) || /^INSERT INTO /i.test(line)) return line
  return line.replace(DEFINER_RE, 'DEFINER=CURRENT_USER')
}

/**
 * A line-by-line stream version of `rewriteDefiners`. mariadb-dump writes an extended INSERT
 * as `INSERT INTO ... VALUES` followed by one row per line, the last ending in `;` (strings
 * never span lines, newlines in them are escaped), so every line up to that `;` is data and
 * passes through unchanged. Bytes are read as latin1 (one character per byte) and written back
 * the same way, so data that is not valid UTF-8 comes out exactly as it went in; the patterns
 * only look for ASCII.
 */
export function definerRewriter(): Transform {
  const decoder = new StringDecoder('latin1')
  let rest = ''
  let inInsert = false
  const line = (l: string): string => {
    if (l === '') return l
    if (!inInsert && !/^INSERT INTO /i.test(l)) return rewriteDefiners(l)
    inInsert = !/;[ \t\r]*$/.test(l)
    return l
  }
  const bytes = (s: string): Buffer => Buffer.from(s, 'latin1')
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
      next(null, bytes(lines.map(line).join('\n')))
    },
    flush(next) {
      const text = rest + decoder.end()
      next(null, text ? bytes(line(text)) : undefined)
    }
  })
}

/** Who a tool connects as; the password only ever travels in MYSQL_PWD. */
export interface DbAccount {
  user: string
  password: string
}

/**
 * Runs a MariaDB client tool against `db` while holding the engine. The password goes through
 * MYSQL_PWD, never the command line, and errors never include the arguments.
 */
async function withTool(
  deps: DumpDeps,
  op: Op,
  db: string,
  account: () => DbAccount | null,
  fn: (exe: string, args: string[], env: NodeJS.ProcessEnv) => Promise<void>
): Promise<void> {
  quoteIdent(db) // Validates the name; it is a plain identifier, so it can't look like an option.
  const release = await deps.engine.hold(op)
  try {
    const port = deps.engine.port()
    const who = account()
    if (port === null || !who || !who.password) throw failure(op, db)
    quoteIdent(who.user)
    const exe = deps.binary.exe(op === 'dump' ? 'mariadb-dump' : 'mariadb')
    // --sandbox (client only) refuses client commands such as \! (run a shell command) in the file.
    const sandbox = op === 'import' ? ['--sandbox'] : []
    const base = [
      '--no-defaults',
      ...sandbox,
      '--host=127.0.0.1',
      `--port=${port}`,
      `--user=${who.user}`
    ]
    await fn(exe, base, { ...process.env, MYSQL_PWD: who.password })
  } finally {
    release()
  }
}

/** Writes a dump of `db` (no CREATE DATABASE/USE, so it imports under any name) to `destFile`. */
export function dumpDatabase(deps: DumpDeps, db: string, destFile: string): Promise<void> {
  const root = (): DbAccount | null => {
    const password = deps.rootPassword()
    return password ? { user: 'root', password } : null
  }
  return withTool(deps, 'dump', db, root, async (exe, base, env) => {
    const proc = (deps.spawn ?? defaultSpawn)(
      exe,
      // --hex-blob writes binary columns as 0x… literals, so their bytes survive any text handling.
      [...base, '--single-transaction', '--hex-blob', '--routines', '--triggers', '--events', db],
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
 * Feeds `srcFile` into the mariadb client connected to `db` as the database's own `account`
 * (never root), so statements reaching beyond that database are refused by the server. The
 * caller empties the database with the admin connection first.
 */
export function importDatabase(
  deps: DumpDeps,
  db: string,
  account: DbAccount,
  srcFile: string
): Promise<void> {
  return withTool(
    deps,
    'import',
    db,
    () => account,
    async (exe, base, env) => {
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
        pipeline(createReadStream(srcFile), definerRewriter(), proc.stdin!)
      )
    }
  )
}

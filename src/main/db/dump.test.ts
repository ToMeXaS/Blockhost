import { EventEmitter } from 'node:events'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { tempDir } from '../test-utils'
import {
  type DumpDeps,
  type ToolProcess,
  definerRewriter,
  dumpDatabase,
  importDatabase,
  rewriteDefiners
} from './dump'

interface FakeRun {
  exe: string
  args: string[]
  env: NodeJS.ProcessEnv | undefined
  windowsHide: boolean | undefined
  stdin: string
}

/** A spawn stand-in: writes `output` to stdout, collects stdin, then exits with `code`. */
function fakeSpawn(opts: { code?: number; output?: string; fail?: Error; stderr?: string } = {}) {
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
        stderr.end(opts.stderr ?? 'some warning\n')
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
        '--hex-blob',
        '--routines',
        '--triggers',
        '--events',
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
  const ACCOUNT = { user: 'srv_main', password: 'db-secret' }

  it("streams the file into the mariadb client as the database's own account", async () => {
    const { spawn, runs } = fakeSpawn()
    const { d, release } = deps(spawn)
    const file = join(await tempDir(), 'srv_main.sql')
    await writeFile(file, 'INSERT INTO t VALUES (1);\n')

    await importDatabase(d, 'srv_main', ACCOUNT, file)

    expect(runs[0]).toMatchObject({
      exe: 'C:\\mariadb\\bin\\mariadb.exe',
      args: [
        '--no-defaults',
        '--sandbox',
        '--host=127.0.0.1',
        '--port=3307',
        '--user=srv_main',
        'srv_main'
      ],
      windowsHide: true,
      stdin: 'INSERT INTO t VALUES (1);\n'
    })
    expect(runs[0].env?.MYSQL_PWD).toBe('db-secret')
    expect(runs[0].args.join(' ')).not.toContain('db-secret')
    expect(runs[0].args.join(' ')).not.toContain('root')
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('passes statements reaching other databases through, but only as the restricted user', async () => {
    const { spawn, runs } = fakeSpawn()
    const { d } = deps(spawn)
    const crafted =
      'USE otherdb;\nGRANT ALL PRIVILEGES ON *.* TO `srv_main`@`%`;\nSET GLOBAL general_log = 1;\n'
    const file = join(await tempDir(), 'srv_main.sql')
    await writeFile(file, crafted)

    await importDatabase(d, 'srv_main', ACCOUNT, file)

    expect(runs[0].stdin).toBe(crafted)
    expect(runs[0].args).toContain('--user=srv_main')
    expect(runs[0].args).not.toContain('--user=root')
    expect(runs[0].env?.MYSQL_PWD).toBe('db-secret')
    expect(runs[0].env?.MYSQL_PWD).not.toBe('r00t-secret')
  })

  it('rejects an invalid account name without starting anything', async () => {
    const { spawn } = fakeSpawn()
    const { d } = deps(spawn)
    await expect(
      importDatabase(d, 'srv_main', { user: '--user=root', password: 'x' }, 'x.sql')
    ).rejects.toMatchObject({ code: 'DB_BAD_NAME' })
    expect(spawn).not.toHaveBeenCalled()
  })

  it('reports the exit code when the import fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { spawn } = fakeSpawn({ code: 1 })
    const { d, release } = deps(spawn)
    const file = join(await tempDir(), 'srv_main.sql')
    await writeFile(file, 'garbage'.repeat(100_000))
    const err = await importDatabase(d, 'srv_main', ACCOUNT, file).catch((e) => e)
    expect(err).toMatchObject({ code: 'DB_IMPORT_FAILED' })
    expect(err.message).toContain('1')
    expect(err.message).not.toContain('db-secret')
    expect(release).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})

describe('tool failures', () => {
  it('logs the end of stderr with the tool name but keeps it out of the error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { spawn } = fakeSpawn({ code: 2, stderr: 'x'.repeat(5000) + 'Got error 1045' })
    const { d } = deps(spawn)
    const err = await dumpDatabase(d, 'srv_main', join(await tempDir(), 'x.sql')).catch((e) => e)
    expect(err.message).not.toContain('Got error')
    expect(warn).toHaveBeenCalledTimes(1)
    const logged = String(warn.mock.calls[0][0])
    expect(logged.startsWith('[mariadb-dump] ')).toBe(true)
    expect(logged).toContain('Got error 1045')
    expect(logged.length).toBeLessThanOrEqual(2048 + '[mariadb-dump] '.length)
    warn.mockRestore()
  })

  it('kills the dump tool when the file cannot be written', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { spawn } = fakeSpawn({ output: 'data' })
    const { d } = deps(spawn)
    const file = join(await tempDir(), 'missing-folder', 'x.sql')
    await expect(dumpDatabase(d, 'srv_main', file)).rejects.toMatchObject({
      code: 'DB_DUMP_FAILED'
    })
    const proc = spawn.mock.results[0].value as ToolProcess
    expect(proc.kill).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('definer rewriting', () => {
  const to = 'DEFINER=CURRENT_USER'

  it('rewrites the definers mariadb-dump writes for views, triggers, routines and events', () => {
    expect(rewriteDefiners('/*!50013 DEFINER=`old_user`@`localhost` SQL SECURITY DEFINER */')).toBe(
      `/*!50013 ${to} SQL SECURITY DEFINER */`
    )
    expect(
      rewriteDefiners(
        '/*!50003 CREATE*/ /*!50017 DEFINER=`root`@`%`*/ /*!50003 TRIGGER t BEFORE INSERT ON a FOR EACH ROW SET NEW.x = 1 */;;'
      )
    ).toBe(
      `/*!50003 CREATE*/ /*!50017 ${to}*/ /*!50003 TRIGGER t BEFORE INSERT ON a FOR EACH ROW SET NEW.x = 1 */;;`
    )
    expect(rewriteDefiners("CREATE DEFINER='a b'@'127.0.0.1' PROCEDURE `p`()")).toBe(
      `CREATE ${to} PROCEDURE \`p\`()`
    )
    expect(
      rewriteDefiners(
        '/*!50106 CREATE*/ /*!50117 DEFINER=`we``ird`@`localhost`*/ /*!50106 EVENT `e` ON SCHEDULE EVERY 1 DAY DO SELECT 1 */ ;;'
      )
    ).toBe(
      `/*!50106 CREATE*/ /*!50117 ${to}*/ /*!50106 EVENT \`e\` ON SCHEDULE EVERY 1 DAY DO SELECT 1 */ ;;`
    )
    expect(rewriteDefiners('CREATE DEFINER=root@localhost FUNCTION f() RETURNS int')).toBe(
      `CREATE ${to} FUNCTION f() RETURNS int`
    )
  })

  it('rewrites CURRENT_USER forms and comments or whitespace around the equals sign', () => {
    expect(rewriteDefiners('CREATE DEFINER = CURRENT_USER VIEW v AS SELECT 1')).toBe(
      `CREATE ${to} VIEW v AS SELECT 1`
    )
    expect(rewriteDefiners('CREATE definer=current_user ( ) VIEW v AS SELECT 1')).toBe(
      `CREATE ${to} VIEW v AS SELECT 1`
    )
    expect(rewriteDefiners('CREATE DEFINER/* x */=/**/`root`@`%` VIEW v AS SELECT 1')).toBe(
      `CREATE ${to} VIEW v AS SELECT 1`
    )
    expect(rewriteDefiners('CREATE DEFINER\t =  root @ localhost VIEW v AS SELECT 1')).toBe(
      `CREATE ${to} VIEW v AS SELECT 1`
    )
  })

  it('leaves data lines untouched', () => {
    const data = "INSERT INTO `t` VALUES (1,'DEFINER=`root`@`localhost`');"
    expect(rewriteDefiners(data)).toBe(data)
    expect(rewriteDefiners("insert into t VALUES ('DEFINER=CURRENT_USER()')")).toBe(
      "insert into t VALUES ('DEFINER=CURRENT_USER()')"
    )
    expect(rewriteDefiners("INSERT INTO `t` VALUES (1,'no definer here');")).toBe(
      "INSERT INTO `t` VALUES (1,'no definer here');"
    )
  })

  it('rewrites across chunk boundaries in the stream', async () => {
    const stream = definerRewriter()
    const out: Buffer[] = []
    stream.on('data', (c: Buffer) => out.push(Buffer.from(c)))
    const done = new Promise((r) => stream.on('end', r))
    stream.write('SELECT 1;\nCREATE DEFINER=`ro')
    stream.write("ot`@`localhost` VIEW v AS SELECT 1;\nINSERT INTO t VALUES ('é')")
    stream.end()
    await done
    expect(Buffer.concat(out).toString('utf8')).toBe(
      `SELECT 1;\nCREATE ${to} VIEW v AS SELECT 1;\nINSERT INTO t VALUES ('é')`
    )
  })

  it('leaves every row of a multi-line INSERT untouched, as mariadb-dump 11.4 writes them', async () => {
    const stream = definerRewriter()
    const out: Buffer[] = []
    stream.on('data', (c: Buffer) => out.push(Buffer.from(c)))
    const done = new Promise((r) => stream.on('end', r))
    const rows = [
      'INSERT INTO `players` VALUES',
      "(1,'Steve','DEFINER=`root`@`localhost`'),",
      "(2,'a;','DEFINER=`x`@`y`'),",
      "(3,'Notch','DEFINER=`root`@`%`');"
    ].join('\n')
    // Split mid-row so the INSERT state has to carry across chunks.
    const input = `${rows}\nCREATE DEFINER=\`root\`@\`localhost\` VIEW v AS SELECT 1;\n`
    stream.write(input.slice(0, 50))
    stream.write(input.slice(50))
    stream.end()
    await done
    expect(Buffer.concat(out).toString('utf8')).toBe(`${rows}\nCREATE ${to} VIEW v AS SELECT 1;\n`)
  })

  it('passes bytes that are not valid UTF-8 through unchanged', async () => {
    const stream = definerRewriter()
    const out: Buffer[] = []
    stream.on('data', (c: Buffer) => out.push(Buffer.from(c)))
    const done = new Promise((r) => stream.on('end', r))
    const raw = Buffer.from([0xff, 0x80, 0xc3, 0x00, 0xa0, 0xc3])
    const dump = (definer: string): Buffer =>
      Buffer.concat([
        Buffer.from("INSERT INTO `t` VALUES (1,'"),
        raw,
        Buffer.from(`');\nCREATE ${definer} VIEW v AS SELECT '`),
        raw,
        Buffer.from("';\n")
      ])
    const input = dump('DEFINER=`root`@`%`')
    // Split inside the bytes, as a read stream may.
    stream.write(input.subarray(0, 29))
    stream.write(input.subarray(29))
    stream.end()
    await done
    expect(Buffer.concat(out)).toEqual(dump(to))
  })

  it('imports with definers turned into the importing account', async () => {
    const { spawn, runs } = fakeSpawn()
    const { d } = deps(spawn)
    const file = join(await tempDir(), 'srv_main.sql')
    await writeFile(file, 'CREATE DEFINER=`gone`@`localhost` PROCEDURE p() SELECT 1;\n')
    await importDatabase(d, 'srv_main_2', { user: 'srv_main_2', password: 'pw' }, file)
    expect(runs[0].stdin).toBe(`CREATE ${to} PROCEDURE p() SELECT 1;\n`)
  })
})

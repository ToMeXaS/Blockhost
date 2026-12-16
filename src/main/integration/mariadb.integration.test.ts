import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { createConnection, type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ServerRecord } from '../../shared/types'
import { MariaDbBinary } from '../db/binary'
import { dumpDatabase, importDatabase, type DumpDeps } from '../db/dump'
import { DbBrowser } from '../db/browser'
import { DbEngine } from '../db/engine'
import { connectAdmin, connectUser } from '../db/mysql'
import { type Crypto, DatabaseRegistry } from '../db/registry'
import { DatabaseService } from '../db/service'
import { extractZip } from '../java/extract'
import { downloadFile } from '../net/download'
import { createHttpClient } from '../net/http'
import { isPortFree } from '../net/port'
import { defaultSpawn, killTree } from '../servers/process'
import { runTool } from '../services'
import { tempDir } from '../test-utils'

/** No Electron safeStorage under vitest: a reversible stand-in. */
const fakeCrypto: Crypto = {
  available: () => true,
  encrypt: (s) => Buffer.from(s, 'utf8').reverse(),
  decrypt: (b) => Buffer.from(b).reverse().toString('utf8')
}

const SERVER = { id: 'srv-1', name: 'Survival' } as ServerRecord

/** Bytes that are not valid UTF-8, plus quote, backslash, newline and NUL. */
const SKIN_HASH = Buffer.from([0xff, 0x80, 0xc3, 0x00, 0x27, 0x5c, 0x0a, 0xa0, 0xc3])
const SKIN_DATA = Buffer.from(Array.from({ length: 1024 }, (_, i) => (i * 37) % 256))

describe('MariaDB end to end (real download)', () => {
  let root: string
  let engine: DbEngine
  let databases: DatabaseService
  let browser: DbBrowser
  let dumpDeps: DumpDeps

  beforeAll(async () => {
    root = await tempDir()
    const registry = new DatabaseRegistry(join(root, 'databases.json'), fakeCrypto)
    await registry.load()
    const binary = new MariaDbBinary({
      root,
      http: createHttpClient(),
      download: downloadFile,
      extractZip
    })
    engine = new DbEngine({
      binary,
      registry,
      dataDir: join(root, 'mariadb', 'data'),
      spawn: defaultSpawn,
      kill: killTree,
      run: runTool,
      isPortFree: async (port) => (await isPortFree(port, '127.0.0.1')) && (await isPortFree(port)),
      connectAdmin: (port, password) => connectAdmin(port, password),
      emit: () => {}
    })
    dumpDeps = { engine, binary, rootPassword: () => registry.rootPassword() }
    databases = new DatabaseService({ registry, engine, servers: () => [SERVER] })
    browser = new DbBrowser({ registry, engine, connect: connectUser })
  })

  afterAll(async () => {
    await engine?.shutdown()
    if (root) await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
  }, 120_000)

  async function connectAs(
    id: string,
    password = databases.revealPassword(id)
  ): Promise<Connection> {
    const info = databases.connectionInfo(id)
    expect(info.port).not.toBeNull()
    return createConnection({
      host: info.host,
      port: info.port!,
      user: info.user,
      password,
      database: info.database
    })
  }

  it('creates, browses, backs up, restores, re-keys and removes a database', async () => {
    const db = await databases.create(SERVER.id, 'luckperms')
    expect(db.name).toBe('survival_luckperms')
    // Keep the engine up for the whole test, as a running server would.
    const release = await engine.hold('test')
    try {
      const conn = await connectAs(db.id)
      try {
        await conn.query(
          'CREATE TABLE players (id INT PRIMARY KEY, name VARCHAR(32) NOT NULL, note TEXT)'
        )
        await conn.query(
          "INSERT INTO players VALUES (1, 'Steve', 'DEFINER=`root`@`localhost`'), (2, 'Alex', NULL), (3, 'Notch', 'é')"
        )
        await conn.query('CREATE TABLE skins (id INT PRIMARY KEY, hash VARBINARY(16), data BLOB)')
        await conn.query('INSERT INTO skins VALUES (1, ?, ?)', [SKIN_HASH, SKIN_DATA])
        await conn.query('CREATE VIEW player_names AS SELECT name FROM players')
        await conn.query('CREATE TABLE audit (player INT)')
        await conn.query(
          'CREATE TRIGGER players_audit AFTER INSERT ON players FOR EACH ROW INSERT INTO audit VALUES (NEW.id)'
        )
      } finally {
        await conn.end()
      }

      const tables = await browser.tables(db.id)
      expect(tables.map((t) => t.name).sort()).toEqual([
        'audit',
        'player_names',
        'players',
        'skins'
      ])
      const page = await browser.rows(db.id, 'players', { offset: 0, limit: 50 })
      expect(page.total).toBe(3)
      expect(page.columns.map((c) => c.name)).toEqual(['id', 'name', 'note'])
      expect(page.rows.map((r) => r[1].v)).toEqual(['Steve', 'Alex', 'Notch'])

      const file = join(root, 'dump.sql')
      await dumpDatabase(dumpDeps, db.name, file)

      const drop = await connectAs(db.id)
      try {
        await drop.query('DROP TABLE players')
        await drop.query('DROP TABLE skins')
      } finally {
        await drop.end()
      }
      expect((await browser.tables(db.id)).map((t) => t.name)).not.toContain('players')

      // As a restore does: empty the database, then import as its own user.
      await databases.recreate(db.id)
      await importDatabase(
        dumpDeps,
        db.name,
        { user: db.user, password: databases.revealPassword(db.id) },
        file
      )

      const restored = await browser.rows(db.id, 'players', { offset: 0, limit: 50 })
      expect(restored.total).toBe(3)
      // Data lines are imported unchanged, DEFINER-looking text included.
      expect(restored.rows[0].map((c) => c.v)).toEqual(['1', 'Steve', 'DEFINER=`root`@`localhost`'])
      expect(restored.rows[2].map((c) => c.v)).toEqual(['3', 'Notch', 'é'])

      const check = await connectAs(db.id)
      try {
        const [view] = (await check.query('SELECT name FROM player_names ORDER BY name')) as [
          { name: string }[],
          unknown
        ]
        expect(view.map((r) => r.name)).toEqual(['Alex', 'Notch', 'Steve'])
        // Binary columns come back byte for byte, bytes that are not valid UTF-8 included.
        const [skins] = (await check.query('SELECT hash, data FROM skins WHERE id = 1')) as [
          { hash: Buffer; data: Buffer }[],
          unknown
        ]
        expect(Buffer.compare(skins[0].hash, SKIN_HASH)).toBe(0)
        expect(Buffer.compare(skins[0].data, SKIN_DATA)).toBe(0)
        await check.query("INSERT INTO players VALUES (4, 'Herobrine', NULL)")
        const [audit] = (await check.query('SELECT player FROM audit ORDER BY player')) as [
          { player: number }[],
          unknown
        ]
        expect(audit.map((r) => r.player)).toContain(4)
        const [definers] = (await check.query(
          'SELECT DEFINER FROM information_schema.VIEWS WHERE TABLE_SCHEMA = ? UNION ALL SELECT DEFINER FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?',
          [db.name, db.name]
        )) as [{ DEFINER: string }[], unknown]
        expect(definers).toHaveLength(2)
        for (const d of definers) expect(d.DEFINER.split('@')[0]).toBe(db.user)
      } finally {
        await check.end()
      }

      const oldPassword = databases.revealPassword(db.id)
      await databases.resetPassword(db.id)
      const newPassword = databases.revealPassword(db.id)
      expect(newPassword).not.toBe(oldPassword)
      const fresh = await connectAs(db.id, newPassword)
      await fresh.end()
      await expect(connectAs(db.id, oldPassword)).rejects.toThrow()
    } finally {
      release()
    }

    await databases.remove(db.id)
    expect(databases.list(SERVER.id)).toEqual([])
    const left = await engine.admin((c) =>
      c.query('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [
        db.name
      ])
    )
    expect(left).toEqual([])

    await engine.shutdown()
    expect(engine.status().state).toBe('stopped')
  })
})

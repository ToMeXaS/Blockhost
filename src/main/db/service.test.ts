import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ServerRecord } from '../../shared/types'
import { tempDir } from '../test-utils'
import type { AdminConnection } from './engine'
import { type Crypto, DatabaseRegistry } from './registry'
import { DatabaseService } from './service'

const crypto: Crypto = {
  available: () => true,
  encrypt: (s) => Buffer.from(s),
  decrypt: (b) => b.toString()
}

type Call = { sql: string; params?: unknown[] }

async function setup(respond: (c: Call) => unknown[] = () => []) {
  const reg = new DatabaseRegistry(join(await tempDir(), 'databases.json'), crypto)
  await reg.load()
  const calls: Call[] = []
  const conn: AdminConnection = {
    query: async (sql, params) => {
      const call = { sql, params }
      calls.push(call)
      return respond(call)
    },
    end: async () => {}
  }
  const engine = {
    admin: <T>(fn: (c: AdminConnection) => Promise<T>) => fn(conn),
    port: () => 3307 as number | null
  }
  const servers = [{ id: 's1', name: 'My Server' }] as ServerRecord[]
  const service = new DatabaseService({ registry: reg, engine, servers: () => servers })
  return { reg, calls, service }
}

describe('DatabaseService', () => {
  it('creates, registers and reveals a password', async () => {
    const { service, calls, reg } = await setup()
    const info = await service.create('s1', 'Main DB')
    expect(info).toMatchObject({
      serverId: 's1',
      name: 'my_server_main_db',
      user: 'my_server_main_db'
    })
    expect(calls[0]).toEqual({
      sql: 'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
      params: ['my_server_main_db']
    })
    expect(calls.slice(1).map((c) => c.sql.split(' ')[0])).toEqual([
      'CREATE',
      'CREATE',
      'CREATE',
      'GRANT'
    ])
    const pw = service.revealPassword(info.id)
    expect(pw).toMatch(/^[A-Za-z0-9]{32}$/)
    expect(calls[2]?.params).toEqual(['my_server_main_db', pw])
    expect(reg.list('s1')).toHaveLength(1)
    expect(service.hasDatabases('s1')).toBe(true)
    expect(service.hasDatabases('s2')).toBe(false)
  })

  it('creates a database with an exact name', async () => {
    const { service, reg } = await setup()
    const info = await service.createNamed('s1', 'old_server_main')
    expect(info).toMatchObject({ serverId: 's1', name: 'old_server_main', user: 'old_server_main' })
    expect(reg.list('s1')).toHaveLength(1)
    await expect(service.createNamed('s1', 'old_server_main')).rejects.toMatchObject({
      code: 'DB_EXISTS'
    })
    await expect(service.createNamed('s1', 'Bad-Name')).rejects.toMatchObject({
      code: 'DB_BAD_NAME'
    })
    await expect(service.createNamed('nope', 'abc')).rejects.toMatchObject({
      code: 'SERVER_NOT_FOUND'
    })
  })

  it('treats a database or account left in the engine but not registered as taken', async () => {
    const orphanDb = await setup((c) =>
      c.sql.startsWith('SELECT SCHEMA_NAME') ? [{ SCHEMA_NAME: 'srv_main' }] : []
    )
    await expect(orphanDb.service.createNamed('s1', 'srv_main')).rejects.toMatchObject({
      code: 'DB_EXISTS'
    })
    expect(orphanDb.calls).toHaveLength(1)
    expect(orphanDb.reg.list()).toHaveLength(0)

    const orphanUser = await setup((c) => {
      if (c.sql.startsWith('CREATE USER')) throw Object.assign(new Error('x'), { errno: 1396 })
      return []
    })
    await expect(orphanUser.service.createNamed('s1', 'srv_main')).rejects.toMatchObject({
      code: 'DB_EXISTS'
    })
  })

  it('recreates a database empty, keeping its character set, account and grant', async () => {
    const { service, calls } = await setup((c) =>
      c.sql.startsWith('SELECT DEFAULT_CHARACTER_SET_NAME')
        ? [{ cs: 'latin1', co: 'latin1_swedish_ci' }]
        : []
    )
    const info = await service.create('s1', 'main')
    const pw = service.revealPassword(info.id)
    calls.length = 0
    await service.recreate(info.id)
    expect(calls.map((c) => c.sql)).toEqual([
      'SELECT DEFAULT_CHARACTER_SET_NAME AS cs, DEFAULT_COLLATION_NAME AS co FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
      'DROP DATABASE IF EXISTS `my_server_main`',
      'CREATE DATABASE `my_server_main` CHARACTER SET latin1 COLLATE latin1_swedish_ci',
      "CREATE USER IF NOT EXISTS ?@'localhost' IDENTIFIED BY ?",
      "CREATE USER IF NOT EXISTS ?@'127.0.0.1' IDENTIFIED BY ?",
      "GRANT ALL PRIVILEGES ON `my_server_main`.* TO ?@'localhost', ?@'127.0.0.1'"
    ])
    expect(calls[3]?.params).toEqual(['my_server_main', pw])
    expect(service.revealPassword(info.id)).toBe(pw)
  })

  it('recreates a database that vanished from the engine with the default character set', async () => {
    const { service, calls } = await setup()
    const info = await service.create('s1', 'main')
    calls.length = 0
    await service.recreate(info.id)
    expect(calls[2]?.sql).toBe(
      'CREATE DATABASE `my_server_main` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
    )
  })

  it('rejects bad suffixes and unknown servers', async () => {
    const { service } = await setup()
    await expect(service.create('s1', 'bad!')).rejects.toMatchObject({ code: 'DB_BAD_NAME' })
    await expect(service.create('s1', '')).rejects.toMatchObject({ code: 'DB_BAD_NAME' })
    await expect(service.create('nope', 'a')).rejects.toMatchObject({ code: 'SERVER_NOT_FOUND' })
  })

  it('reports a collision with the registry or the server', async () => {
    const { service } = await setup()
    await service.create('s1', 'a')
    await expect(service.create('s1', 'A')).rejects.toMatchObject({ code: 'DB_EXISTS' })
    const other = await setup((c) => (c.sql.startsWith('SELECT SCHEMA_NAME') ? [{ x: 1 }] : []))
    await expect(other.service.create('s1', 'a')).rejects.toMatchObject({
      code: 'DB_EXISTS',
      message: 'A database with that name already exists.'
    })
    expect(other.calls).toHaveLength(1)
  })

  it('rolls back and does not register when a statement fails', async () => {
    const { service, calls, reg } = await setup((c) => {
      if (c.sql.startsWith('GRANT')) throw new Error('boom')
      return []
    })
    await expect(service.create('s1', 'a')).rejects.toThrow('boom')
    expect(reg.list()).toHaveLength(0)
    expect(calls.slice(-3).map((c) => c.sql.split(' ').slice(0, 2).join(' '))).toEqual([
      'DROP USER',
      'DROP USER',
      'DROP DATABASE'
    ])
  })

  it('serialises concurrent creates of the same name', async () => {
    const { service, reg } = await setup()
    const results = await Promise.allSettled([service.create('s1', 'a'), service.create('s1', 'a')])
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
    expect((results[1] as PromiseRejectedResult).reason).toMatchObject({ code: 'DB_EXISTS' })
    expect(reg.list()).toHaveLength(1)
  })

  it('does not drop a pre-existing account', async () => {
    const { service, calls, reg } = await setup((c) => {
      if (c.sql.startsWith('CREATE USER')) throw Object.assign(new Error('x'), { errno: 1396 })
      return []
    })
    await expect(service.create('s1', 'a')).rejects.toMatchObject({ code: 'DB_EXISTS' })
    expect(reg.list()).toHaveLength(0)
    expect(calls.some((c) => c.sql.startsWith('DROP USER'))).toBe(false)
    expect(calls.at(-1)?.sql).toBe('DROP DATABASE IF EXISTS `my_server_a`')
  })

  it('undoes only the steps that completed', async () => {
    const { service, calls } = await setup((c) => {
      if (c.sql.includes("'127.0.0.1' IDENTIFIED")) throw new Error('boom')
      return []
    })
    await expect(service.create('s1', 'a')).rejects.toThrow('boom')
    expect(calls.slice(-2).map((c) => c.sql)).toEqual([
      "DROP USER IF EXISTS ?@'localhost'",
      'DROP DATABASE IF EXISTS `my_server_a`'
    ])
    expect(calls.some((c) => c.sql.includes("DROP USER IF EXISTS ?@'127.0.0.1'"))).toBe(false)
  })

  it('maps driver errors to friendly errors', async () => {
    const { service } = await setup((c) => {
      if (c.sql.startsWith('CREATE DATABASE'))
        throw Object.assign(new Error('secret detail'), { code: 'ER_X', errno: 1007 })
      return []
    })
    await expect(service.create('s1', 'a')).rejects.toMatchObject({
      code: 'DB_FAILED',
      message: 'The database engine refused the request: ER_X'
    })
  })

  it('restores the old password when saving the new one fails', async () => {
    const { service, calls, reg } = await setup()
    const info = await service.create('s1', 'a')
    const old = service.revealPassword(info.id)
    reg.setPassword = async () => {
      throw new Error('disk full')
    }
    calls.length = 0
    await expect(service.resetPassword(info.id)).rejects.toThrow('disk full')
    expect(calls).toHaveLength(4)
    expect(calls[2]?.params).toEqual([info.user, old])
    expect(calls[3]?.params).toEqual([info.user, old])
  })

  it('orders rows by primary key and allows odd table names', async () => {
    const { service, calls } = await setup((c) => {
      if (c.sql.includes('information_schema.TABLES'))
        return [{ TABLE_NAME: 'we`ird-name', TABLE_ROWS: 0, DATA_LENGTH: 0, INDEX_LENGTH: 0 }]
      if (c.sql.includes('information_schema.COLUMNS')) return [{ COLUMN_NAME: 'id' }]
      if (c.sql.includes('KEY_COLUMN_USAGE')) return [{ COLUMN_NAME: 'id' }, { COLUMN_NAME: 'b`c' }]
      if (c.sql.startsWith('SELECT COUNT')) return [{ n: 0 }]
      return []
    })
    const info = await service.create('s1', 'a')
    await service.rows(info.id, 'we`ird-name', 0)
    expect(calls.find((c) => c.sql.startsWith('SELECT *'))?.sql).toBe(
      'SELECT * FROM `my_server_a`.`we``ird-name` ORDER BY `id`, `b``c` LIMIT 50 OFFSET 0'
    )
  })

  it('falls back to the saved port, then to none', async () => {
    const { service, reg } = await setup()
    const info = await service.create('s1', 'a')
    const engine = { admin: async () => undefined as never, port: () => null }
    const offline = new DatabaseService({ registry: reg, engine, servers: () => [] })
    expect(offline.connectionInfo(info.id)).toMatchObject({ port: null, jdbcUrl: null })
    await reg.setPort(3310)
    expect(offline.connectionInfo(info.id)).toMatchObject({
      port: 3310,
      jdbcUrl: 'jdbc:mariadb://127.0.0.1:3310/my_server_a'
    })
  })

  it('removeAllFor continues past failures and reports a count', async () => {
    const { service, reg } = await setup((c) => {
      if (c.sql.startsWith('DROP DATABASE') && c.sql.includes('`my_server_a`'))
        throw new Error('nope')
      return []
    })
    const first = await service.create('s1', 'a')
    await service.create('s1', 'b')
    await expect(service.removeAllFor('s1')).rejects.toMatchObject({
      code: 'DB_FAILED',
      message: 'Could not remove 1 of 2 databases for this server.'
    })
    expect(reg.list().map((d) => d.id)).toEqual([first.id])
  })

  it('resets a password in the registry and the server', async () => {
    const { service, calls } = await setup()
    const info = await service.create('s1', 'a')
    const before = service.revealPassword(info.id)
    calls.length = 0
    await service.resetPassword(info.id)
    const after = service.revealPassword(info.id)
    expect(after).not.toBe(before)
    expect(calls.map((c) => c.params)).toEqual([
      [info.user, after],
      [info.user, after]
    ])
  })

  it('removes a database and unregisters it', async () => {
    const { service, calls, reg } = await setup()
    const info = await service.create('s1', 'a')
    calls.length = 0
    await service.remove(info.id)
    expect(calls[0]?.sql).toBe('DROP DATABASE IF EXISTS `my_server_a`')
    expect(reg.list()).toHaveLength(0)
  })

  it('removes every database of a server', async () => {
    const { service, reg } = await setup()
    await service.create('s1', 'a')
    await service.create('s1', 'b')
    await service.removeAllFor('s1')
    expect(reg.list()).toHaveLength(0)
  })

  it('lists tables with sizes', async () => {
    const { service } = await setup((c) =>
      c.sql.includes('information_schema.TABLES')
        ? [{ TABLE_NAME: 'users', TABLE_ROWS: '5', DATA_LENGTH: '100', INDEX_LENGTH: '20' }]
        : []
    )
    const info = await service.create('s1', 'a')
    expect(await service.tables(info.id)).toEqual([{ name: 'users', rows: 5, bytes: 120 }])
  })

  it('pages rows only for known tables', async () => {
    const { service, calls } = await setup((c) => {
      if (c.sql.includes('information_schema.TABLES'))
        return [{ TABLE_NAME: 'users', TABLE_ROWS: 1, DATA_LENGTH: 1, INDEX_LENGTH: 1 }]
      if (c.sql.includes('information_schema.COLUMNS'))
        return [{ COLUMN_NAME: 'id' }, { COLUMN_NAME: 'blob' }]
      if (c.sql.startsWith('SELECT COUNT')) return [{ n: '120' }]
      if (c.sql.startsWith('SELECT *')) return [{ id: 1, blob: Buffer.from([1, 2]) }]
      return []
    })
    const info = await service.create('s1', 'a')
    const page = await service.rows(info.id, 'users', 50)
    expect(page).toEqual({
      columns: ['id', 'blob'],
      rows: [['1', '(binary, 2 bytes)']],
      total: 120,
      offset: 50
    })
    expect(calls.find((c) => c.sql.startsWith('SELECT *'))).toEqual({
      sql: 'SELECT * FROM `my_server_a`.`users` LIMIT 50 OFFSET 50',
      params: undefined
    })
    await expect(service.rows(info.id, 'users`; DROP', 0)).rejects.toMatchObject({
      code: 'DB_BAD_NAME'
    })
    await expect(service.rows(info.id, 'other', 0)).rejects.toMatchObject({ code: 'DB_BAD_NAME' })
    await expect(service.rows(info.id, 'users', -1)).rejects.toMatchObject({ code: 'DB_BAD_NAME' })
  })

  it('describes the connection', async () => {
    const { service } = await setup()
    const info = await service.create('s1', 'a')
    expect(service.connectionInfo(info.id)).toEqual({
      host: '127.0.0.1',
      port: 3307,
      database: 'my_server_a',
      user: 'my_server_a',
      jdbcUrl: 'jdbc:mariadb://127.0.0.1:3307/my_server_a'
    })
  })

  it('keeps question marks in identifiers away from placeholders', async () => {
    const { service, calls } = await setup((c) => {
      if (c.sql.includes('information_schema.TABLES'))
        return [{ TABLE_NAME: 't?', TABLE_ROWS: 0, DATA_LENGTH: 0, INDEX_LENGTH: 0 }]
      if (c.sql.includes('information_schema.COLUMNS')) return [{ COLUMN_NAME: 'a?b' }]
      if (c.sql.includes('KEY_COLUMN_USAGE')) return [{ COLUMN_NAME: 'a?b' }]
      if (c.sql.startsWith('SELECT COUNT')) return [{ n: 0 }]
      return []
    })
    const info = await service.create('s1', 'a')
    await service.rows(info.id, 't?', 100)
    for (const c of calls.filter((x) => x.sql.includes('`t?`'))) {
      expect(c.params ?? []).toEqual([])
    }
    expect(calls.find((c) => c.sql.startsWith('SELECT *'))?.sql).toBe(
      'SELECT * FROM `my_server_a`.`t?` ORDER BY `a?b` LIMIT 50 OFFSET 100'
    )
  })
})

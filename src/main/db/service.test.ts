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
    expect(calls[0]).toEqual({ sql: 'SHOW DATABASES LIKE ?', params: ['my_server_main_db'] })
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
    const other = await setup((c) => (c.sql.startsWith('SHOW DATABASES') ? [{ x: 1 }] : []))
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
      'DROP DATABASE',
      'DROP USER',
      'DROP USER'
    ])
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
      sql: 'SELECT * FROM `my_server_a`.`users` LIMIT 50 OFFSET ?',
      params: [50]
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
})

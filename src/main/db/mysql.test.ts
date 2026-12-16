import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import {
  connectAdmin,
  connectUser,
  type MysqlConnectionLike,
  type MysqlUserConnectionLike
} from './mysql'

function fake() {
  const ee = new EventEmitter()
  const conn = {
    query: vi.fn(
      async (_sql: string, _params?: unknown[]) => [[{ a: 1 }], []] as [unknown, unknown]
    ),
    end: vi.fn(async () => {}),
    on: (e: string, l: (...a: unknown[]) => void) => ee.on(e, l)
  } satisfies MysqlConnectionLike
  const create = vi.fn(async (_o: unknown) => conn)
  return { ee, conn, create }
}

describe('connectAdmin', () => {
  it('passes safe options and returns rows', async () => {
    const { conn, create } = fake()
    const admin = await connectAdmin(3306, 'pw', create)
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      host: '127.0.0.1',
      port: 3306,
      user: 'root',
      multipleStatements: false,
      supportBigNumbers: true,
      bigNumberStrings: true,
      dateStrings: true,
      jsonStrings: true
    })
    expect(await admin.query('SELECT 1', [1])).toEqual([{ a: 1 }])
    expect(conn.query).toHaveBeenCalledWith('SELECT 1', [1])
  })

  it('survives a socket error and then reports DB_DISCONNECTED', async () => {
    const { ee, create } = fake()
    const admin = await connectAdmin(3306, 'pw', create)
    expect(() => ee.emit('error', new Error('reset'))).not.toThrow()
    await expect(admin.query('SELECT 1')).rejects.toMatchObject({
      code: 'DB_DISCONNECTED',
      message: 'Lost the connection to the database engine.'
    })
    await expect(admin.end()).resolves.toBeUndefined()
  })

  it('marks fatal query errors as disconnects', async () => {
    const { conn, create } = fake()
    const admin = await connectAdmin(3306, 'pw', create)
    conn.query.mockRejectedValueOnce(Object.assign(new Error('gone'), { fatal: true }))
    await expect(admin.query('SELECT 1')).rejects.toMatchObject({ code: 'DB_DISCONNECTED' })
    await expect(admin.query('SELECT 1')).rejects.toMatchObject({ code: 'DB_DISCONNECTED' })
  })

  it('passes other query errors through', async () => {
    const { conn, create } = fake()
    const admin = await connectAdmin(3306, 'pw', create)
    conn.query.mockRejectedValueOnce(Object.assign(new Error('syntax'), { errno: 1064 }))
    await expect(admin.query('x')).rejects.toMatchObject({ errno: 1064 })
    await expect(admin.query('SELECT 1')).resolves.toBeTruthy()
  })
})

function fakeUser() {
  const ee = new EventEmitter()
  const conn = {
    query: vi.fn(
      async (_o: { sql: string; rowsAsArray?: boolean }) =>
        [[{ a: 1 }], [{ name: 'a' }]] as [unknown, unknown]
    ),
    execute: vi.fn(
      async (_o: { sql: string; rowsAsArray?: boolean }, _v: unknown[]) =>
        [[{ a: 2 }], [{ name: 'a' }]] as [unknown, unknown]
    ),
    end: vi.fn(async () => {}),
    on: (e: string, l: (...a: unknown[]) => void) => ee.on(e, l)
  } satisfies MysqlUserConnectionLike
  const create = vi.fn(async (_o: unknown) => conn)
  return { ee, conn, create }
}

describe('connectUser', () => {
  it('connects as the user to its database with a statement time limit', async () => {
    const { conn, create } = fakeUser()
    await connectUser(3307, 'u1', 'pw', 'db1', create)
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      host: '127.0.0.1',
      port: 3307,
      user: 'u1',
      password: 'pw',
      database: 'db1',
      multipleStatements: false,
      dateStrings: true,
      bigNumberStrings: true,
      supportBigNumbers: true,
      jsonStrings: true,
      flags: ['FOUND_ROWS']
    })
    expect(conn.query).toHaveBeenCalledWith({ sql: 'SET SESSION max_statement_time = 30' })
  })

  it('uses execute when there are params and query otherwise', async () => {
    const { conn, create } = fakeUser()
    const c = await connectUser(3307, 'u1', 'pw', 'db1', create)
    expect(await c.query('SELECT ?', ['x'])).toEqual({ rows: [{ a: 2 }], fields: [{ name: 'a' }] })
    expect(conn.execute).toHaveBeenCalledWith({ sql: 'SELECT ?', rowsAsArray: false }, ['x'])
    await c.query('SELECT 1', [], { arrays: true })
    expect(conn.query).toHaveBeenLastCalledWith({ sql: 'SELECT 1', rowsAsArray: true })
  })

  it('reports DB_DISCONNECTED after a socket error', async () => {
    const { ee, create } = fakeUser()
    const c = await connectUser(3307, 'u1', 'pw', 'db1', create)
    ee.emit('error', new Error('reset'))
    await expect(c.query('SELECT 1')).rejects.toMatchObject({ code: 'DB_DISCONNECTED' })
  })

  it('closes the connection when the time limit cannot be set', async () => {
    const { conn, create } = fakeUser()
    conn.query.mockRejectedValueOnce(new Error('nope'))
    await expect(connectUser(3307, 'u1', 'pw', 'db1', create)).rejects.toThrow('nope')
    expect(conn.end).toHaveBeenCalled()
  })
})

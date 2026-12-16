import { describe, expect, it, vi } from 'vitest'
import { AppError } from '../errors'
import { DbBrowser } from './browser'
import type { UserConnection, UserQueryResult } from './mysql'

type Call = { sql: string; params?: (string | null)[]; arrays?: boolean }
const INFO = { id: 'd1', serverId: 's1', name: 'my_db', user: 'my_user', createdAt: '' }

const COLS = [
  {
    COLUMN_NAME: 'id',
    COLUMN_TYPE: 'int(11)',
    DATA_TYPE: 'int',
    IS_NULLABLE: 'NO',
    COLUMN_DEFAULT: null,
    EXTRA: 'auto_increment',
    COLUMN_COMMENT: ''
  },
  {
    COLUMN_NAME: 'name',
    COLUMN_TYPE: 'varchar(32)',
    DATA_TYPE: 'varchar',
    IS_NULLABLE: 'YES',
    COLUMN_DEFAULT: null,
    EXTRA: '',
    COLUMN_COMMENT: ''
  },
  {
    COLUMN_NAME: 'skin',
    COLUMN_TYPE: 'blob',
    DATA_TYPE: 'blob',
    IS_NULLABLE: 'YES',
    COLUMN_DEFAULT: null,
    EXTRA: '',
    COLUMN_COMMENT: ''
  }
]
const PK = [{ INDEX_NAME: 'PRIMARY', COLUMN_NAME: 'id', NON_UNIQUE: 0 }]

function setup(respond: (c: Call) => UserQueryResult['rows']) {
  const calls: Call[] = []
  const conn: UserConnection = {
    query: async (sql, params, opts) => {
      calls.push({ sql, params, arrays: opts?.arrays })
      return { rows: respond({ sql, params }), fields: [] }
    },
    end: vi.fn(async () => {})
  }
  const release = vi.fn()
  const connect = vi.fn(async () => conn)
  const browser = new DbBrowser({
    registry: { get: () => INFO, password: () => 'secret' },
    engine: { hold: async () => release, port: () => 3307 },
    connect
  })
  return { browser, calls, connect, release, conn }
}

const schema = (c: Call) => {
  if (c.sql.includes('information_schema.TABLES'))
    return [
      {
        TABLE_NAME: 'players',
        TABLE_ROWS: '2',
        DATA_LENGTH: '10',
        INDEX_LENGTH: '5',
        ENGINE: 'InnoDB',
        TABLE_COLLATION: 'utf8mb4_unicode_ci'
      }
    ]
  if (c.sql.includes('information_schema.COLUMNS')) return COLS
  if (c.sql.includes('information_schema.STATISTICS')) return PK
  return undefined
}

describe('DbBrowser', () => {
  it('connects as the database user and releases the hold', async () => {
    const { browser, connect, release, conn } = setup((c) => schema(c) ?? [])
    expect(await browser.tables('d1')).toEqual([{ name: 'players', rows: 2, bytes: 15 }])
    expect(connect).toHaveBeenCalledWith(3307, 'my_user', 'secret', 'my_db')
    expect(release).toHaveBeenCalledTimes(1)
    expect(conn.end).toHaveBeenCalledTimes(1)
  })

  it('releases the hold when the query fails', async () => {
    const { browser, release } = setup(() => {
      throw Object.assign(new Error('x'), { errno: 1146, sqlMessage: "Table doesn't exist" })
    })
    await expect(browser.tables('d1')).rejects.toMatchObject({
      code: 'DB_QUERY',
      message: "Table doesn't exist"
    })
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('pages rows with columns, key, truncation and binary cells', async () => {
    const long = 'x'.repeat(250)
    const { browser, calls } = setup((c) => {
      const s = schema(c)
      if (s) return s
      if (c.sql.startsWith('SELECT COUNT(*)')) return [['120']]
      if (c.sql.startsWith('SELECT `id`'))
        return [
          ['1', long, Buffer.from([1, 2])],
          ['2', null, null]
        ]
      return []
    })
    const page = await browser.rows('d1', 'players', { offset: 50, limit: 25 })
    expect(page.columns.map((c) => [c.name, c.key, c.binary, c.nullable])).toEqual([
      ['id', true, false, false],
      ['name', false, false, true],
      ['skin', false, true, true]
    ])
    expect(page.keyColumns).toEqual(['id'])
    expect(page.rows[0]).toEqual([
      { v: '1' },
      { v: 'x'.repeat(200), truncated: true },
      { v: '(binary, 2 bytes)' }
    ])
    expect(page.rows[1]).toEqual([{ v: '2' }, { v: null }, { v: null }])
    expect(page).toMatchObject({ total: 120, offset: 50, limit: 25 })
    const select = calls.find((c) => c.sql.startsWith('SELECT `id`'))!
    expect(select.sql).toBe(
      'SELECT `id`, `name`, `skin` FROM `players` ORDER BY `id` LIMIT 25 OFFSET 50'
    )
    expect(select.arrays).toBe(true)
  })

  it('sorts, searches non-binary columns and counts with the same filter', async () => {
    const { browser, calls } = setup(
      (c) => schema(c) ?? (c.sql.startsWith('SELECT COUNT') ? [['0']] : [])
    )
    await browser.rows('d1', 'players', {
      offset: 0,
      limit: 50,
      sort: { column: 'name', dir: 'desc' },
      search: { term: '5%' }
    })
    const select = calls.find((c) => c.sql.startsWith('SELECT `id`'))!
    expect(select.sql).toBe(
      'SELECT `id`, `name`, `skin` FROM `players` WHERE CAST(`id` AS CHAR) LIKE ? OR CAST(`name` AS CHAR) LIKE ? ORDER BY `name` DESC, `id` LIMIT 50 OFFSET 0'
    )
    expect(select.params).toEqual(['%5\\%%', '%5\\%%'])
    const count = calls.find((c) => c.sql.startsWith('SELECT COUNT'))!
    expect(count.sql).toBe(
      'SELECT COUNT(*) FROM `players` WHERE CAST(`id` AS CHAR) LIKE ? OR CAST(`name` AS CHAR) LIKE ?'
    )
    await browser.rows('d1', 'players', {
      offset: 0,
      limit: 50,
      search: { term: 'a', column: 'name' }
    })
    expect(calls.filter((c) => c.sql.startsWith('SELECT `id`')).at(-1)!.sql).toContain(
      'WHERE CAST(`name` AS CHAR) LIKE ? ORDER BY `id`'
    )
  })

  it('rejects unknown tables, columns, binary search columns and bad limits', async () => {
    const { browser } = setup((c) => schema(c) ?? [])
    const bad = { code: 'DB_BAD_NAME' }
    await expect(browser.rows('d1', 'nope', { offset: 0, limit: 50 })).rejects.toMatchObject(bad)
    await expect(
      browser.rows('d1', 'players', { offset: 0, limit: 50, sort: { column: 'x', dir: 'asc' } })
    ).rejects.toMatchObject(bad)
    await expect(
      browser.rows('d1', 'players', { offset: 0, limit: 50, search: { term: 'a', column: 'skin' } })
    ).rejects.toMatchObject(bad)
    await expect(
      browser.rows('d1', 'players', { offset: 0, limit: 7 as 50 })
    ).rejects.toMatchObject(bad)
    await expect(browser.rows('d1', 'players', { offset: -1, limit: 50 })).rejects.toMatchObject(
      bad
    )
  })

  it('falls back to a unique NOT NULL key and to read-only', async () => {
    let stats: unknown[] = [{ INDEX_NAME: 'u_name', COLUMN_NAME: 'id', NON_UNIQUE: 0 }]
    const { browser } = setup((c) => {
      if (c.sql.includes('information_schema.STATISTICS')) return stats
      return schema(c) ?? (c.sql.startsWith('SELECT COUNT') ? [['0']] : [])
    })
    expect((await browser.rows('d1', 'players', { offset: 0, limit: 50 })).keyColumns).toEqual([
      'id'
    ])
    stats = [{ INDEX_NAME: 'u_name', COLUMN_NAME: 'name', NON_UNIQUE: 0 }] // nullable column
    expect((await browser.rows('d1', 'players', { offset: 0, limit: 50 })).keyColumns).toBeNull()
    stats = []
    expect((await browser.rows('d1', 'players', { offset: 0, limit: 50 })).keyColumns).toBeNull()
  })

  it('reads one full value by key', async () => {
    const { browser, calls } = setup(
      (c) => schema(c) ?? (c.sql.startsWith('SELECT `name`') ? [['full value']] : [])
    )
    expect(await browser.cell('d1', 'players', { id: '1' }, 'name')).toBe('full value')
    expect(calls.at(-1)).toMatchObject({
      sql: 'SELECT `name` FROM `players` WHERE `id` = ? LIMIT 2',
      params: ['1']
    })
  })

  it('reports a missing row, a wrong key and an oversized value', async () => {
    let result: unknown[] = []
    const { browser } = setup((c) => schema(c) ?? result)
    await expect(browser.cell('d1', 'players', { id: '1' }, 'name')).rejects.toMatchObject({
      code: 'DB_GONE'
    })
    await expect(browser.cell('d1', 'players', { name: '1' }, 'name')).rejects.toMatchObject({
      code: 'DB_BAD_NAME'
    })
    result = [['y'.repeat(1_048_577)]]
    await expect(browser.cell('d1', 'players', { id: '1' }, 'name')).rejects.toMatchObject({
      code: 'DB_TOO_LARGE'
    })
  })

  it('describes the structure', async () => {
    const { browser } = setup((c) => {
      if (c.sql.includes('information_schema.STATISTICS'))
        return [...PK, { INDEX_NAME: 'idx_name', COLUMN_NAME: 'name', NON_UNIQUE: 1 }]
      if (c.sql.includes('REFERENTIAL_CONSTRAINTS'))
        return [
          {
            CONSTRAINT_NAME: 'fk_x',
            COLUMN_NAME: 'id',
            REFERENCED_TABLE_NAME: 'other',
            REFERENCED_COLUMN_NAME: 'oid',
            UPDATE_RULE: 'CASCADE',
            DELETE_RULE: 'RESTRICT'
          }
        ]
      return schema(c) ?? []
    })
    const s = await browser.structure('d1', 'players')
    expect(s.indexes).toEqual([
      { name: 'PRIMARY', columns: ['id'], unique: true },
      { name: 'idx_name', columns: ['name'], unique: false }
    ])
    expect(s.foreignKeys).toEqual([
      {
        name: 'fk_x',
        columns: ['id'],
        refTable: 'other',
        refColumns: ['oid'],
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      }
    ])
    expect(s).toMatchObject({
      engine: 'InnoDB',
      collation: 'utf8mb4_unicode_ci',
      rows: 2,
      bytes: 15
    })
    expect(s.columns[0]).toMatchObject({
      name: 'id',
      type: 'int(11)',
      extra: 'auto_increment',
      key: true
    })
  })

  it('treats BIT and geometry columns as binary: not searched and never a key', async () => {
    const bitCols = [
      { ...COLS[0], COLUMN_NAME: 'flag', COLUMN_TYPE: 'bit(1)', DATA_TYPE: 'bit' },
      { ...COLS[1], COLUMN_NAME: 'spot', COLUMN_TYPE: 'point', DATA_TYPE: 'point' },
      COLS[1]
    ]
    const { browser, calls } = setup((c) => {
      if (c.sql.includes('information_schema.COLUMNS')) return bitCols
      if (c.sql.includes('information_schema.STATISTICS'))
        return [{ INDEX_NAME: 'PRIMARY', COLUMN_NAME: 'flag', NON_UNIQUE: 0 }]
      return schema(c) ?? (c.sql.startsWith('SELECT COUNT') ? [['0']] : [])
    })
    const page = await browser.rows('d1', 'players', {
      offset: 0,
      limit: 50,
      search: { term: 'x' }
    })
    expect(page.columns.map((c) => [c.name, c.binary])).toEqual([
      ['flag', true],
      ['spot', true],
      ['name', false]
    ])
    expect(page.keyColumns).toBeNull()
    const select = calls.find((c) => c.sql.startsWith('SELECT `flag`'))!
    expect(select.sql).toBe(
      'SELECT `flag`, `spot`, `name` FROM `players` WHERE CAST(`name` AS CHAR) LIKE ? LIMIT 50 OFFSET 0'
    )
    expect(select.params).toEqual(['%x%'])
  })

  it('quotes odd table and column names when searching', async () => {
    const oddCols = [{ ...COLS[0], COLUMN_NAME: 'a?b' }, COLS[1]]
    const { browser, calls } = setup((c) => {
      if (c.sql.includes('information_schema.TABLES')) return [{ TABLE_NAME: 'we`ird?' }]
      if (c.sql.includes('information_schema.COLUMNS')) return oddCols
      if (c.sql.includes('information_schema.STATISTICS'))
        return [{ INDEX_NAME: 'PRIMARY', COLUMN_NAME: 'a?b', NON_UNIQUE: 0 }]
      return c.sql.startsWith('SELECT COUNT') ? [['0']] : []
    })
    await browser.rows('d1', 'we`ird?', { offset: 0, limit: 25, search: { term: 'z' } })
    const select = calls.find((c) => c.sql.startsWith('SELECT `a?b`'))!
    expect(select.sql).toBe(
      'SELECT `a?b`, `name` FROM `we``ird?` WHERE CAST(`a?b` AS CHAR) LIKE ? OR CAST(`name` AS CHAR) LIKE ? ORDER BY `a?b` LIMIT 25 OFFSET 0'
    )
    expect(select.params).toHaveLength(2)
    const count = calls.find((c) => c.sql.startsWith('SELECT COUNT'))!
    expect(count.sql).toBe(
      'SELECT COUNT(*) FROM `we``ird?` WHERE CAST(`a?b` AS CHAR) LIKE ? OR CAST(`name` AS CHAR) LIKE ?'
    )
    expect(count.params).toHaveLength(2)
  })

  it('fails clearly when the engine has no port', async () => {
    const browser = new DbBrowser({
      registry: { get: () => INFO, password: () => 'secret' },
      engine: { hold: async () => () => {}, port: () => null },
      connect: vi.fn()
    })
    await expect(browser.tables('d1')).rejects.toBeInstanceOf(AppError)
  })
})

describe('DbBrowser.apply', () => {
  const ok = { affectedRows: 1, insertId: 0 }

  it('runs every change in one transaction', async () => {
    const { browser, calls } = setup((c) => schema(c) ?? ok)
    const res = await browser.apply('d1', 'players', [
      { op: 'update', key: { id: '1' }, values: { name: 'Steve' } },
      { op: 'insert', values: { name: 'New' } },
      { op: 'delete', key: { id: '2' } }
    ])
    expect(res).toEqual({ applied: 3 })
    const writes = calls.filter((c) => !c.sql.includes('information_schema')).map((c) => c.sql)
    expect(writes).toEqual([
      'START TRANSACTION',
      'UPDATE `players` SET `name` = ? WHERE `id` = ? LIMIT 1',
      'INSERT INTO `players` (`name`) VALUES (?)',
      'DELETE FROM `players` WHERE `id` = ? LIMIT 1',
      'COMMIT'
    ])
  })

  it('rolls back when a row is gone', async () => {
    const { browser, calls } = setup(
      (c) => schema(c) ?? (c.sql.startsWith('DELETE') ? { affectedRows: 0 } : ok)
    )
    await expect(
      browser.apply('d1', 'players', [
        { op: 'update', key: { id: '1' }, values: { name: 'a' } },
        { op: 'delete', key: { id: '2' } }
      ])
    ).rejects.toMatchObject({
      code: 'DB_CONFLICT',
      message: 'Row 2 changed or was removed since it was loaded. Reload and try again.'
    })
    expect(calls.at(-1)?.sql).toBe('ROLLBACK')
    expect(calls.some((c) => c.sql === 'COMMIT')).toBe(false)
  })

  it('rolls back and keeps the MariaDB message on a bad value', async () => {
    const { browser, calls } = setup((c) => {
      const s = schema(c)
      if (s) return s
      if (c.sql.startsWith('UPDATE'))
        throw Object.assign(new Error('x'), {
          errno: 1366,
          sqlMessage: "Incorrect integer value: 'abc'"
        })
      return ok
    })
    await expect(
      browser.apply('d1', 'players', [{ op: 'update', key: { id: '1' }, values: { id: 'abc' } }])
    ).rejects.toMatchObject({ code: 'DB_QUERY', message: "Incorrect integer value: 'abc'" })
    expect(calls.at(-1)?.sql).toBe('ROLLBACK')
  })

  it('refuses read-only tables, unknown and binary columns, and bad keys before writing', async () => {
    let stats: unknown[] = PK
    const { browser, calls } = setup((c) =>
      c.sql.includes('information_schema.STATISTICS') ? stats : (schema(c) ?? ok)
    )
    await expect(
      browser.apply('d1', 'players', [{ op: 'insert', values: { nope: '1' } }])
    ).rejects.toMatchObject({ code: 'DB_BAD_NAME' })
    await expect(
      browser.apply('d1', 'players', [{ op: 'insert', values: { skin: '1' } }])
    ).rejects.toMatchObject({ code: 'DB_BAD_NAME' })
    await expect(
      browser.apply('d1', 'players', [{ op: 'delete', key: { name: 'x' } }])
    ).rejects.toMatchObject({ code: 'DB_BAD_NAME' })
    stats = []
    await expect(
      browser.apply('d1', 'players', [{ op: 'delete', key: { id: '1' } }])
    ).rejects.toMatchObject({ code: 'DB_READ_ONLY' })
    expect(calls.some((c) => c.sql === 'START TRANSACTION')).toBe(false)
  })
})

describe('DbBrowser.query', () => {
  it('returns result sets capped at 1,000 rows', async () => {
    const many = Array.from({ length: 1001 }, (_, i) => [String(i)])
    const { browser, calls } = setup(() => many)
    const res = await browser.query('d1', 'SELECT id FROM players;')
    expect(calls.at(-1)).toMatchObject({ sql: 'SELECT id FROM players', arrays: true })
    expect(res).toMatchObject({ kind: 'rows', truncated: true })
    if (res.kind === 'rows') expect(res.rows).toHaveLength(1000)
  })

  it('returns affected rows for writes', async () => {
    const { browser } = setup(() => ({ affectedRows: 3, insertId: 7 }))
    expect(await browser.query('d1', 'UPDATE players SET name = 1')).toEqual({
      kind: 'ok',
      affected: 3,
      insertId: 7
    })
  })

  it('shows the first result set of a CALL', async () => {
    const conn: UserConnection = {
      query: async (sql) =>
        sql.startsWith('SET SESSION')
          ? { rows: { affectedRows: 0 } }
          : {
              rows: [[['1']], { affectedRows: 0 }],
              fields: [[{ name: 'x' }], undefined] as unknown as { name: string }[]
            },
      end: async () => {}
    }
    const browser = new DbBrowser({
      registry: { get: () => INFO, password: () => 'secret' },
      engine: { hold: async () => () => {}, port: () => 3307 },
      connect: async () => conn
    })
    expect(await browser.query('d1', 'CALL p()')).toEqual({
      kind: 'rows',
      columns: ['x'],
      rows: [[{ v: '1' }]],
      truncated: false
    })
  })

  it('reports a CALL without result sets as done', async () => {
    const { browser } = setup(() => [{ affectedRows: 0 }])
    expect(await browser.query('d1', 'CALL p()')).toEqual({
      kind: 'ok',
      affected: 0,
      insertId: 0
    })
  })

  it('refuses dropping or creating databases and empty input', async () => {
    const { browser, calls } = setup(() => [])
    await expect(browser.query('d1', 'DROP DATABASE my_db')).rejects.toMatchObject({
      code: 'DB_REFUSED',
      message: 'Use Delete on the database card instead.'
    })
    await expect(browser.query('d1', ' ; ')).rejects.toMatchObject({ code: 'DB_QUERY' })
    expect(calls).toHaveLength(0)
  })

  it('maps the statement timeout', async () => {
    const { browser } = setup(() => {
      throw Object.assign(new Error('x'), { errno: 1969 })
    })
    await expect(browser.query('d1', 'SELECT SLEEP(40)')).rejects.toMatchObject({
      code: 'DB_TIMEOUT',
      message: 'The query took longer than 30 seconds and was stopped.'
    })
  })
})

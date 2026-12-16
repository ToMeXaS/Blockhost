import type {
  DbApplyResult,
  DbCell,
  DbColumnInfo,
  DbForeignKeyInfo,
  DbIndexInfo,
  DbQueryResult,
  DbRowsPage,
  DbRowsQuery,
  DbStructure,
  DbTableInfo
} from '../../shared/types'
import {
  buildChanges,
  escapeLike,
  quoteName,
  refusedReason,
  stripTrailingSemicolons,
  type DbChange
} from '../../shared/dbChanges'
import { AppError } from '../errors'
import type { DbEngine } from './engine'
import { browserError } from './friendly'
import type { UserConnection } from './mysql'
import type { DatabaseRegistry } from './registry'

export const PAGE_SIZES = [25, 50, 100, 250] as const
export const MAX_CELL_CHARS = 200
export const MAX_VALUE_CHARS = 1_048_576
export const MAX_RESULT_ROWS = 1000

/** Types whose values arrive as raw bytes: not shown, searched, edited or used as a row key. */
const BINARY_TYPES = new Set([
  'binary',
  'varbinary',
  'tinyblob',
  'blob',
  'mediumblob',
  'longblob',
  'bit',
  'geometry',
  'point',
  'linestring',
  'polygon',
  'multipoint',
  'multilinestring',
  'multipolygon',
  'geometrycollection'
])

export interface DbBrowserDeps {
  registry: Pick<DatabaseRegistry, 'get' | 'password'>
  engine: Pick<DbEngine, 'hold' | 'port'>
  connect: (
    port: number,
    user: string,
    password: string,
    database: string
  ) => Promise<UserConnection>
}

type Row = Record<string, unknown>
const badName = (what: string): AppError => new AppError('DB_BAD_NAME', what)

/** Shortens a value to at most MAX_CELL_CHARS code points (so emoji aren't cut in half). */
function cellOf(v: unknown): DbCell {
  if (v === null || v === undefined) return { v: null }
  if (Buffer.isBuffer(v)) return { v: `(binary, ${v.length} bytes)` }
  const s = typeof v === 'object' ? (JSON.stringify(v) ?? String(v)) : String(v)
  if (s.length <= MAX_CELL_CHARS) return { v: s }
  const chars = Array.from(s)
  return chars.length > MAX_CELL_CHARS
    ? { v: chars.slice(0, MAX_CELL_CHARS).join(''), truncated: true }
    : { v: s }
}

interface TableMeta {
  columns: DbColumnInfo[]
  keyColumns: string[] | null
  stats: Row[]
}

export class DbBrowser {
  constructor(private readonly deps: DbBrowserDeps) {}

  tables(id: string): Promise<DbTableInfo[]> {
    return this.withConn(id, (c, db) => this.tablesOf(c, db))
  }

  async rows(id: string, table: string, q: DbRowsQuery): Promise<DbRowsPage> {
    if (!(PAGE_SIZES as readonly number[]).includes(q.limit)) throw badName('Invalid page size.')
    if (!Number.isSafeInteger(q.offset) || q.offset < 0) throw badName('Invalid page offset.')
    return this.withConn(id, async (c, db) => {
      const meta = await this.meta(c, db, table)
      const names = meta.columns.map((col) => col.name)
      if (q.sort && !names.includes(q.sort.column)) throw badName('That column does not exist.')
      let where = ''
      let params: string[] = []
      const term = q.search?.term ?? ''
      if (term) {
        let cols = meta.columns.filter((col) => !col.binary).map((col) => col.name)
        if (q.search?.column !== undefined) {
          const col = meta.columns.find((x) => x.name === q.search!.column)
          if (!col || col.binary) throw badName('That column cannot be searched.')
          cols = [col.name]
        }
        if (cols.length === 0) where = ' WHERE 0'
        else {
          where = ` WHERE ${cols.map((n) => `CAST(${quoteName(n)} AS CHAR) LIKE ?`).join(' OR ')}`
          params = cols.map(() => `%${escapeLike(term)}%`)
        }
      }
      const order: string[] = []
      if (q.sort) order.push(`${quoteName(q.sort.column)}${q.sort.dir === 'desc' ? ' DESC' : ''}`)
      for (const k of meta.keyColumns ?? []) if (k !== q.sort?.column) order.push(quoteName(k))
      const from = ` FROM ${quoteName(table)}${where}`
      const data = await c.query(
        `SELECT ${names.map(quoteName).join(', ')}${from}${order.length ? ` ORDER BY ${order.join(', ')}` : ''} LIMIT ${q.limit} OFFSET ${q.offset}`,
        params,
        { arrays: true }
      )
      const count = await c.query(`SELECT COUNT(*)${from}`, params, { arrays: true })
      return {
        columns: meta.columns,
        rows: (data.rows as unknown[][]).map((r) => r.map(cellOf)),
        keyColumns: meta.keyColumns,
        total: Number((count.rows as unknown[][])[0]?.[0] ?? 0),
        offset: q.offset,
        limit: q.limit
      }
    })
  }

  cell(
    id: string,
    table: string,
    key: Record<string, string>,
    column: string
  ): Promise<string | null> {
    return this.withConn(id, async (c, db) => {
      const meta = await this.meta(c, db, table)
      const col = meta.columns.find((x) => x.name === column)
      if (!col) throw badName('That column does not exist.')
      if (col.binary) throw badName('Binary values cannot be shown.')
      this.checkKey(meta, key)
      const keys = meta.keyColumns!
      const res = await c.query(
        `SELECT ${quoteName(column)} FROM ${quoteName(table)} WHERE ${keys.map((k) => `${quoteName(k)} = ?`).join(' AND ')} LIMIT 2`,
        keys.map((k) => key[k]),
        { arrays: true }
      )
      const rows = res.rows as unknown[][]
      if (rows.length === 0) throw new AppError('DB_GONE', 'That row no longer exists.')
      const v = rows[0][0]
      if (v === null || v === undefined) return null
      const s = typeof v === 'object' ? (JSON.stringify(v) ?? String(v)) : String(v)
      if (s.length > MAX_VALUE_CHARS)
        throw new AppError('DB_TOO_LARGE', 'This value is too large to show here.')
      return s
    })
  }

  structure(id: string, table: string): Promise<DbStructure> {
    return this.withConn(id, async (c, db) => {
      const t = (await this.tablesRaw(c, db)).find((r) => String(r.TABLE_NAME) === table)
      if (!t) throw badName('That table does not exist.')
      const meta = await this.meta(c, db, table)
      const indexes: DbIndexInfo[] = []
      for (const s of meta.stats) {
        const name = String(s.INDEX_NAME)
        let ix = indexes.find((i) => i.name === name)
        if (!ix) indexes.push((ix = { name, columns: [], unique: Number(s.NON_UNIQUE) === 0 }))
        ix.columns.push(String(s.COLUMN_NAME))
      }
      const fkRows = (
        await c.query(
          'SELECT k.CONSTRAINT_NAME, k.COLUMN_NAME, k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME, r.UPDATE_RULE, r.DELETE_RULE FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND r.TABLE_NAME = k.TABLE_NAME WHERE k.TABLE_SCHEMA = ? AND k.TABLE_NAME = ? ORDER BY k.CONSTRAINT_NAME, k.ORDINAL_POSITION',
          [db, table]
        )
      ).rows as Row[]
      const foreignKeys: DbForeignKeyInfo[] = []
      for (const r of fkRows) {
        const name = String(r.CONSTRAINT_NAME)
        let fk = foreignKeys.find((f) => f.name === name)
        if (!fk) {
          foreignKeys.push(
            (fk = {
              name,
              columns: [],
              refTable: String(r.REFERENCED_TABLE_NAME),
              refColumns: [],
              onUpdate: String(r.UPDATE_RULE),
              onDelete: String(r.DELETE_RULE)
            })
          )
        }
        fk.columns.push(String(r.COLUMN_NAME))
        fk.refColumns.push(String(r.REFERENCED_COLUMN_NAME))
      }
      return {
        columns: meta.columns,
        indexes,
        foreignKeys,
        engine: t.ENGINE == null ? null : String(t.ENGINE),
        collation: t.TABLE_COLLATION == null ? null : String(t.TABLE_COLLATION),
        rows: Number(t.TABLE_ROWS ?? 0),
        bytes: Number(t.DATA_LENGTH ?? 0) + Number(t.INDEX_LENGTH ?? 0)
      }
    })
  }

  apply(id: string, table: string, changes: DbChange[]): Promise<DbApplyResult> {
    return this.withConn(id, async (c, db) => {
      const meta = await this.meta(c, db, table)
      // Read-only tables are refused outright (throws DB_READ_ONLY), before any other check.
      if (!meta.keyColumns) this.checkKey(meta, {})
      const writable = (name: string): void => {
        const col = meta.columns.find((x) => x.name === name)
        if (!col || col.binary) throw badName(`Column ${name} can't be changed here.`)
      }
      for (const ch of changes) {
        if (ch.op !== 'insert') this.checkKey(meta, ch.key as Record<string, string>)
        if (ch.op !== 'delete') Object.keys(ch.values).forEach(writable)
      }
      const statements = buildChanges(table, changes)
      await c.query('START TRANSACTION')
      try {
        for (const [i, s] of statements.entries()) {
          const res = await c.query(s.sql, s.params)
          const affected = Number((res.rows as { affectedRows?: unknown }).affectedRows ?? 0)
          if (s.expectOne && affected !== 1) {
            // One statement per change, so i + 1 is the change's place in the saved list.
            throw new AppError(
              'DB_CONFLICT',
              `Row ${i + 1} changed or was removed since it was loaded. Reload and try again.`
            )
          }
        }
        await c.query('COMMIT')
      } catch (err) {
        await c.query('ROLLBACK').catch(() => {})
        throw err
      }
      return { applied: changes.length }
    })
  }

  query(id: string, sql: string): Promise<DbQueryResult> {
    const text = stripTrailingSemicolons(sql)
    if (!text) return Promise.reject(new AppError('DB_QUERY', 'Type a query first.'))
    const refused = refusedReason(text)
    if (refused) return Promise.reject(new AppError('DB_REFUSED', refused))
    return this.withConn(id, async (c) => {
      // Plain SELECTs without their own LIMIT stop at 1,001 rows on the server.
      await c.query(`SET SESSION sql_select_limit = ${MAX_RESULT_ROWS + 1}`)
      const res = await c.query(text, undefined, { arrays: true })
      let data = res.rows
      let fields = res.fields
      // A CALL returns its result sets followed by a status header: show the first result set.
      if (Array.isArray(data) && data.length > 0 && !Array.isArray(data.at(-1))) {
        if (!Array.isArray(data[0])) return { kind: 'ok', affected: 0, insertId: 0 }
        data = data[0]
        fields = (fields as unknown as ({ name: string }[] | undefined)[] | undefined)?.[0]
      }
      if (Array.isArray(data)) {
        const rows = data as unknown[][]
        return {
          kind: 'rows',
          columns: (fields ?? []).map((f) => f.name),
          rows: rows.slice(0, MAX_RESULT_ROWS).map((r) => r.map(cellOf)),
          truncated: rows.length > MAX_RESULT_ROWS
        }
      }
      const h = res.rows as { affectedRows?: unknown; insertId?: unknown }
      return {
        kind: 'ok',
        affected: Number(h.affectedRows ?? 0),
        insertId: Number(h.insertId ?? 0)
      }
    })
  }

  /** Opens a connection as the database's own user inside an engine hold. */
  protected async withConn<T>(
    id: string,
    fn: (c: UserConnection, db: string) => Promise<T>
  ): Promise<T> {
    const info = this.deps.registry.get(id)
    let release: (() => void) | null = null
    let conn: UserConnection | null = null
    try {
      release = await this.deps.engine.hold('browser')
      const port = this.deps.engine.port()
      if (port === null) throw new AppError('DB_FAILED', "The database engine isn't running.")
      conn = await this.deps.connect(port, info.user, this.deps.registry.password(id), info.name)
      return await fn(conn, info.name)
    } catch (err) {
      throw browserError(err)
    } finally {
      if (conn) await conn.end().catch(() => {})
      release?.()
    }
  }

  protected checkKey(meta: TableMeta, key: Record<string, string>): void {
    const keys = meta.keyColumns
    if (!keys) {
      throw new AppError(
        'DB_READ_ONLY',
        "This table has no primary or unique key, so rows can't be edited here."
      )
    }
    const given = Object.keys(key)
    if (given.length !== keys.length || !keys.every((k) => typeof key[k] === 'string')) {
      throw badName('That row key does not match the table.')
    }
  }

  private async tablesRaw(c: UserConnection, db: string): Promise<Row[]> {
    return (
      await c.query(
        'SELECT TABLE_NAME, TABLE_ROWS, DATA_LENGTH, INDEX_LENGTH, ENGINE, TABLE_COLLATION FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
        [db]
      )
    ).rows as Row[]
  }

  private async tablesOf(c: UserConnection, db: string): Promise<DbTableInfo[]> {
    return (await this.tablesRaw(c, db)).map((r) => ({
      name: String(r.TABLE_NAME),
      rows: Number(r.TABLE_ROWS ?? 0),
      bytes: Number(r.DATA_LENGTH ?? 0) + Number(r.INDEX_LENGTH ?? 0)
    }))
  }

  /** Columns + row key for a table that must exist; the only source of names we interpolate. */
  protected async meta(c: UserConnection, db: string, table: string): Promise<TableMeta> {
    if (!(await this.tablesRaw(c, db)).some((r) => String(r.TABLE_NAME) === table)) {
      throw badName('That table does not exist.')
    }
    const cols = (
      await c.query(
        'SELECT COLUMN_NAME, COLUMN_TYPE, DATA_TYPE, IS_NULLABLE, COLUMN_DEFAULT, EXTRA, COLUMN_COMMENT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
        [db, table]
      )
    ).rows as Row[]
    if (cols.length === 0) throw badName('That table does not exist.')
    const stats = (
      await c.query(
        "SELECT INDEX_NAME, COLUMN_NAME, NON_UNIQUE FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY INDEX_NAME = 'PRIMARY' DESC, INDEX_NAME, SEQ_IN_INDEX",
        [db, table]
      )
    ).rows as Row[]
    const columns: DbColumnInfo[] = cols.map((r) => ({
      name: String(r.COLUMN_NAME),
      type: String(r.COLUMN_TYPE),
      nullable: String(r.IS_NULLABLE) === 'YES',
      default: r.COLUMN_DEFAULT == null ? null : String(r.COLUMN_DEFAULT),
      extra: String(r.EXTRA ?? ''),
      comment: String(r.COLUMN_COMMENT ?? ''),
      key: false,
      binary: BINARY_TYPES.has(String(r.DATA_TYPE).toLowerCase())
    }))
    const keyColumns = pickKey(stats, columns)
    for (const col of columns) col.key = keyColumns?.includes(col.name) ?? false
    return { columns, keyColumns, stats }
  }
}

/** PRIMARY, else the first unique index whose columns are all NOT NULL and not binary. */
function pickKey(stats: Row[], columns: DbColumnInfo[]): string[] | null {
  const byIndex = new Map<string, { unique: boolean; cols: string[] }>()
  for (const s of stats) {
    const name = String(s.INDEX_NAME)
    const ix = byIndex.get(name) ?? { unique: Number(s.NON_UNIQUE) === 0, cols: [] }
    ix.cols.push(String(s.COLUMN_NAME))
    byIndex.set(name, ix)
  }
  const usable = (cols: string[]) =>
    cols.every((n) => {
      const col = columns.find((c) => c.name === n)
      return !!col && !col.binary
    })
  const primary = byIndex.get('PRIMARY')
  if (primary && usable(primary.cols)) return primary.cols
  for (const [name, ix] of byIndex) {
    if (name === 'PRIMARY' || !ix.unique || !usable(ix.cols)) continue
    if (ix.cols.every((n) => columns.find((c) => c.name === n)?.nullable === false)) return ix.cols
  }
  return null
}

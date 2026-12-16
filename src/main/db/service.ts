import type { DatabaseInfo, DbRowsPage, DbTableInfo, ServerRecord } from '../../shared/types'
import { AppError } from '../errors'
import type { AdminConnection, DbEngine } from './engine'
import { databaseName, newPassword, quoteIdent, userName } from './names'
import type { DatabaseRegistry } from './registry'
import {
  createStatements,
  displayCell,
  dropStatements,
  passwordStatements,
  type Statement
} from './sql'

export const PAGE_SIZE = 50
const SUFFIX_RE = /^[A-Za-z0-9 _-]{1,24}$/
const TABLE_RE = /^[A-Za-z0-9_$]{1,64}$/

export interface DatabaseServiceDeps {
  registry: DatabaseRegistry
  engine: Pick<DbEngine, 'admin' | 'port'>
  servers: () => ServerRecord[]
}

async function run(c: AdminConnection, statements: Statement[]): Promise<void> {
  for (const s of statements) await c.query(s.sql, s.params)
}

export class DatabaseService {
  constructor(private readonly deps: DatabaseServiceDeps) {}

  list(serverId: string): DatabaseInfo[] {
    return this.deps.registry.list(serverId)
  }

  hasDatabases(serverId: string): boolean {
    return this.deps.registry.list(serverId).length > 0
  }

  async create(serverId: string, suffix: string): Promise<DatabaseInfo> {
    const server = this.deps.servers().find((s) => s.id === serverId)
    if (!server) throw new AppError('SERVER_NOT_FOUND', 'That server no longer exists')
    if (!SUFFIX_RE.test(suffix)) {
      throw new AppError(
        'DB_BAD_NAME',
        'Use 1 to 24 letters, numbers, spaces, hyphens or underscores for the database name.'
      )
    }
    const db = databaseName(server.name, suffix)
    const user = userName(db)
    const exists = (): AppError =>
      new AppError('DB_EXISTS', 'A database with that name already exists.')
    if (this.deps.registry.list().some((d) => d.name === db)) throw exists()

    const password = newPassword()
    return this.deps.engine.admin(async (c) => {
      const found = await c.query('SHOW DATABASES LIKE ?', [db])
      if (found.length > 0) throw exists()
      try {
        await run(c, createStatements(db, user, password))
        return await this.deps.registry.add({ serverId, name: db, user }, password)
      } catch (err) {
        await run(c, dropStatements(db, user)).catch(() => {})
        throw err
      }
    })
  }

  revealPassword(id: string): string {
    return this.deps.registry.password(id)
  }

  async resetPassword(id: string): Promise<void> {
    const info = this.deps.registry.get(id)
    const password = newPassword()
    await this.deps.engine.admin((c) => run(c, passwordStatements(info.user, password)))
    await this.deps.registry.setPassword(id, password)
  }

  async remove(id: string): Promise<void> {
    const info = this.deps.registry.get(id)
    await this.deps.engine.admin((c) => run(c, dropStatements(info.name, info.user)))
    await this.deps.registry.remove(id)
  }

  async removeAllFor(serverId: string): Promise<void> {
    for (const info of this.deps.registry.list(serverId)) await this.remove(info.id)
  }

  async tables(id: string): Promise<DbTableInfo[]> {
    const info = this.deps.registry.get(id)
    return this.deps.engine.admin((c) => this.tablesOf(c, info.name))
  }

  async rows(id: string, table: string, offset: number): Promise<DbRowsPage> {
    const info = this.deps.registry.get(id)
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new AppError('DB_BAD_NAME', 'Invalid page offset.')
    }
    return this.deps.engine.admin(async (c) => {
      const known = await this.tablesOf(c, info.name)
      if (!TABLE_RE.test(table) || !known.some((t) => t.name === table)) {
        throw new AppError('DB_BAD_NAME', 'That table does not exist.')
      }
      const from = `${quoteIdent(info.name)}.\`${table}\``
      const cols = (await c.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
        [info.name, table]
      )) as Record<string, unknown>[]
      const columns = cols.map((r) => String(r.COLUMN_NAME))
      const data = (await c.query(`SELECT * FROM ${from} LIMIT ${PAGE_SIZE} OFFSET ?`, [
        offset
      ])) as Record<string, unknown>[]
      const count = (await c.query(`SELECT COUNT(*) AS n FROM ${from}`)) as Record<
        string,
        unknown
      >[]
      return {
        columns,
        rows: data.map((r) => columns.map((k) => displayCell(r[k]))),
        total: Number(count[0]?.n ?? 0),
        offset
      }
    })
  }

  connectionInfo(id: string): {
    host: '127.0.0.1'
    port: number | null
    database: string
    user: string
    jdbcUrl: string
  } {
    const info = this.deps.registry.get(id)
    const port = this.deps.engine.port()
    return {
      host: '127.0.0.1',
      port,
      database: info.name,
      user: info.user,
      jdbcUrl: `jdbc:mariadb://127.0.0.1:${port ?? 3306}/${info.name}`
    }
  }

  private async tablesOf(c: AdminConnection, schema: string): Promise<DbTableInfo[]> {
    const rows = (await c.query(
      'SELECT TABLE_NAME, TABLE_ROWS, DATA_LENGTH, INDEX_LENGTH FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
      [schema]
    )) as Record<string, unknown>[]
    return rows.map((r) => ({
      name: String(r.TABLE_NAME),
      rows: Number(r.TABLE_ROWS ?? 0),
      bytes: Number(r.DATA_LENGTH ?? 0) + Number(r.INDEX_LENGTH ?? 0)
    }))
  }
}

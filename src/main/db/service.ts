import type {
  DatabaseInfo,
  DbConnectionInfo,
  DbRowsPage,
  DbTableInfo,
  ServerRecord
} from '../../shared/types'
import { AppError } from '../errors'
import type { AdminConnection, DbEngine } from './engine'
import { IDENT_RE, databaseName, newPassword, quoteIdent, userName } from './names'
import type { DatabaseRegistry } from './registry'
import {
  createStatements,
  displayCell,
  dropDatabaseStatement,
  dropStatements,
  dropUserStatement,
  passwordStatements,
  recreateStatements,
  type Statement
} from './sql'

export const PAGE_SIZE = 50
const SUFFIX_RE = /^[A-Za-z0-9 _-]{1,24}$/
const ER_CANNOT_USER = 1396

export interface DatabaseServiceDeps {
  registry: Pick<
    DatabaseRegistry,
    'list' | 'get' | 'add' | 'password' | 'setPassword' | 'remove' | 'port'
  >
  engine: Pick<DbEngine, 'admin' | 'port'>
  servers: () => ServerRecord[]
}

export type ConnectionInfo = DbConnectionInfo

const existsError = (): AppError =>
  new AppError('DB_EXISTS', 'A database with that name already exists.')

/** Turns raw driver errors into friendly AppErrors; anything else passes through. */
function friendly(err: unknown): unknown {
  if (err instanceof AppError) return err
  const e = err as { errno?: unknown; code?: unknown } | null
  if (e && typeof e === 'object' && (typeof e.errno === 'number' || typeof e.code === 'string')) {
    if (e.errno === ER_CANNOT_USER) return existsError()
    const code = typeof e.code === 'string' ? e.code : `error ${String(e.errno)}`
    return new AppError('DB_FAILED', `The database engine refused the request: ${code}`)
  }
  return err
}

async function run(c: AdminConnection, statements: Statement[]): Promise<void> {
  for (const s of statements) await c.query(s.sql, s.params)
}

const ident = (name: string): string => `\`${name.replace(/`/g, '``')}\``

export class DatabaseService {
  private createLock: Promise<unknown> = Promise.resolve()

  constructor(private readonly deps: DatabaseServiceDeps) {}

  list(serverId: string): DatabaseInfo[] {
    return this.deps.registry.list(serverId)
  }

  hasDatabases(serverId: string): boolean {
    return this.deps.registry.list(serverId).length > 0
  }

  create(serverId: string, suffix: string): Promise<DatabaseInfo> {
    return this.serialCreate(() => {
      const server = this.server(serverId)
      if (!SUFFIX_RE.test(suffix)) {
        throw new AppError(
          'DB_BAD_NAME',
          'Use 1 to 24 letters, numbers, spaces, hyphens or underscores for the database name.'
        )
      }
      return this.createNow(serverId, databaseName(server.name, suffix))
    })
  }

  /** Creates a database with exactly this name (used when restoring backups). */
  createNamed(serverId: string, name: string): Promise<DatabaseInfo> {
    return this.serialCreate(() => {
      this.server(serverId)
      if (!IDENT_RE.test(name)) {
        throw new AppError('DB_BAD_NAME', 'That is not a valid database name.')
      }
      return this.createNow(serverId, name)
    })
  }

  /** Drops and re-creates the database empty, keeping its character set, account and grant. */
  async recreate(id: string): Promise<void> {
    const info = this.deps.registry.get(id)
    const password = this.deps.registry.password(id)
    await this.admin(async (c) => {
      const found = (await c.query(
        'SELECT DEFAULT_CHARACTER_SET_NAME AS cs, DEFAULT_COLLATION_NAME AS co FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
        [info.name]
      )) as Record<string, unknown>[]
      await run(c, recreateStatements(info.name, info.user, password, found[0]?.cs, found[0]?.co))
    })
  }

  private serialCreate(fn: () => Promise<DatabaseInfo>): Promise<DatabaseInfo> {
    const job = this.createLock.then(fn)
    this.createLock = job.catch(() => {})
    return job
  }

  private server(serverId: string): ServerRecord {
    const server = this.deps.servers().find((s) => s.id === serverId)
    if (!server) throw new AppError('SERVER_NOT_FOUND', 'That server no longer exists')
    return server
  }

  private async createNow(serverId: string, db: string): Promise<DatabaseInfo> {
    const user = userName(db)
    if (this.deps.registry.list().some((d) => d.name === db)) throw existsError()

    const password = newPassword()
    return this.admin(async (c) => {
      const found = await c.query(
        'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
        [db]
      )
      if (found.length > 0) throw existsError()
      const statements = createStatements(db, user, password)
      // Statement 0 creates the database, 1 and 2 the accounts, 3 the grant.
      let done = 0
      try {
        for (const s of statements) {
          await c.query(s.sql, s.params)
          done++
        }
        return await this.deps.registry.add({ serverId, name: db, user }, password)
      } catch (err) {
        const undo: Statement[] = []
        if (done >= 3) undo.push(dropUserStatement(user, '127.0.0.1'))
        if (done >= 2) undo.push(dropUserStatement(user, 'localhost'))
        if (done >= 1) undo.push(dropDatabaseStatement(db))
        for (const s of undo) await c.query(s.sql, s.params).catch(() => {})
        throw err
      }
    })
  }

  revealPassword(id: string): string {
    return this.deps.registry.password(id)
  }

  async resetPassword(id: string): Promise<void> {
    const info = this.deps.registry.get(id)
    const old = this.deps.registry.password(id)
    const password = newPassword()
    await this.admin(async (c) => {
      await run(c, passwordStatements(info.user, password))
      try {
        await this.deps.registry.setPassword(id, password)
      } catch (err) {
        await run(c, passwordStatements(info.user, old)).catch(() => {})
        throw err
      }
    })
  }

  async remove(id: string): Promise<void> {
    const info = this.deps.registry.get(id)
    await this.admin((c) => run(c, dropStatements(info.name, info.user)))
    await this.deps.registry.remove(id)
  }

  async removeAllFor(serverId: string): Promise<void> {
    const all = this.deps.registry.list(serverId)
    let failed = 0
    for (const info of all) {
      try {
        await this.remove(info.id)
      } catch {
        failed++
      }
    }
    if (failed > 0) {
      throw new AppError(
        'DB_FAILED',
        `Could not remove ${failed} of ${all.length} databases for this server.`
      )
    }
  }

  async tables(id: string): Promise<DbTableInfo[]> {
    const info = this.deps.registry.get(id)
    return this.admin((c) => this.tablesOf(c, info.name))
  }

  async rows(id: string, table: string, offset: number): Promise<DbRowsPage> {
    const info = this.deps.registry.get(id)
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new AppError('DB_BAD_NAME', 'Invalid page offset.')
    }
    return this.admin(async (c) => {
      const known = await this.tablesOf(c, info.name)
      if (!known.some((t) => t.name === table)) {
        throw new AppError('DB_BAD_NAME', 'That table does not exist.')
      }
      const from = `${quoteIdent(info.name)}.${ident(table)}`
      const cols = (await c.query(
        'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION',
        [info.name, table]
      )) as Record<string, unknown>[]
      const columns = cols.map((r) => String(r.COLUMN_NAME))
      const pk = (await c.query(
        "SELECT COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = 'PRIMARY' ORDER BY ORDINAL_POSITION",
        [info.name, table]
      )) as Record<string, unknown>[]
      const order =
        pk.length > 0 ? ` ORDER BY ${pk.map((r) => ident(String(r.COLUMN_NAME))).join(', ')}` : ''
      // Identifiers are interpolated, so this statement takes no parameters: the offset is a
      // validated safe integer, and a `?` in a name must not be read as a placeholder.
      const data = (await c.query(
        `SELECT * FROM ${from}${order} LIMIT ${PAGE_SIZE} OFFSET ${offset}`
      )) as Record<string, unknown>[]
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

  connectionInfo(id: string): ConnectionInfo {
    const info = this.deps.registry.get(id)
    const port = this.deps.engine.port() ?? this.deps.registry.port()
    return {
      host: '127.0.0.1',
      port,
      database: info.name,
      user: info.user,
      jdbcUrl: port === null ? null : `jdbc:mariadb://127.0.0.1:${port}/${info.name}`
    }
  }

  private async admin<T>(fn: (c: AdminConnection) => Promise<T>): Promise<T> {
    try {
      return await this.deps.engine.admin(fn)
    } catch (err) {
      throw friendly(err)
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

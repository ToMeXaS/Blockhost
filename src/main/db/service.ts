import type { DatabaseInfo, DbConnectionInfo, ServerRecord } from '../../shared/types'
import { AppError } from '../errors'
import type { AdminConnection, DbEngine } from './engine'
import { existsError, friendly } from './friendly'
import { IDENT_RE, databaseName, newPassword, userName } from './names'
import type { DatabaseRegistry } from './registry'
import {
  createStatements,
  dropDatabaseStatement,
  dropStatements,
  dropUserStatement,
  passwordStatements,
  recreateStatements,
  type Statement
} from './sql'

const SUFFIX_RE = /^[A-Za-z0-9 _-]{1,24}$/

export interface DatabaseServiceDeps {
  registry: Pick<
    DatabaseRegistry,
    'list' | 'get' | 'add' | 'password' | 'setPassword' | 'remove' | 'reorder' | 'port'
  >
  engine: Pick<DbEngine, 'admin' | 'port'>
  servers: () => ServerRecord[]
}

export type ConnectionInfo = DbConnectionInfo

async function run(c: AdminConnection, statements: Statement[]): Promise<void> {
  for (const s of statements) await c.query(s.sql, s.params)
}

export class DatabaseService {
  private createLock: Promise<unknown> = Promise.resolve()

  constructor(private readonly deps: DatabaseServiceDeps) {}

  list(serverId: string): DatabaseInfo[] {
    return this.deps.registry.list(serverId)
  }

  reorder(serverId: string, ids: string[]): Promise<void> {
    return this.deps.registry.reorder(serverId, ids)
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

  connectionInfo(id: string): ConnectionInfo {
    const info = this.deps.registry.get(id)
    const port = this.deps.engine.port() ?? this.deps.registry.port()
    return {
      host: '127.0.0.1',
      port,
      database: info.name,
      user: info.user,
      jdbcUrl: port === null ? null : `jdbc:mysql://127.0.0.1:${port}/${info.name}`
    }
  }

  private async admin<T>(fn: (c: AdminConnection) => Promise<T>): Promise<T> {
    try {
      return await this.deps.engine.admin(fn)
    } catch (err) {
      throw friendly(err)
    }
  }
}

import { createConnection, type ConnectionOptions } from 'mysql2/promise'
import { AppError } from '../errors'
import type { AdminConnection } from './engine'

/** The slice of a mysql2 connection this wrapper relies on. */
export interface MysqlConnectionLike {
  query(sql: string, params?: unknown[]): Promise<[unknown, unknown]>
  end(): Promise<void>
  on(event: string, listener: (...args: unknown[]) => void): unknown
}

export type CreateConnection = (options: ConnectionOptions) => Promise<MysqlConnectionLike>

const LOST_CODES = new Set(['PROTOCOL_CONNECTION_LOST', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT'])

function disconnected(): AppError {
  return new AppError('DB_DISCONNECTED', 'Lost the connection to the database engine.')
}

function isConnectionLoss(err: unknown): boolean {
  const e = err as { fatal?: boolean; code?: string } | null
  return !!e && (e.fatal === true || (typeof e.code === 'string' && LOST_CODES.has(e.code)))
}

export async function connectAdmin(
  port: number,
  password: string,
  create: CreateConnection = createConnection as unknown as CreateConnection
): Promise<AdminConnection> {
  const conn = await create({
    host: '127.0.0.1',
    port,
    user: 'root',
    password,
    multipleStatements: false,
    connectTimeout: 5000,
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: true,
    jsonStrings: true
  })
  let closed = false
  // A dropped socket emits 'error'; without a listener that would be an uncaught exception.
  conn.on('error', () => {
    closed = true
  })
  conn.on('end', () => {
    closed = true
  })
  return {
    async query(sql, params) {
      if (closed) throw disconnected()
      try {
        // `query` (client-side escaping) is deliberate: CREATE/ALTER USER and GRANT
        // cannot be run as prepared statements.
        const [rows] = await conn.query(sql, params)
        return rows as unknown[]
      } catch (err) {
        if (isConnectionLoss(err)) {
          closed = true
          throw disconnected()
        }
        throw err
      }
    },
    async end() {
      if (closed) return
      closed = true
      await conn.end().catch(() => {})
    }
  }
}

export const STATEMENT_TIMEOUT_S = 30

export interface UserQueryResult {
  rows: unknown
  /** Present for result sets. */
  fields?: { name: string }[]
}

export interface UserConnection {
  query(
    sql: string,
    params?: (string | null)[],
    opts?: { arrays?: boolean }
  ): Promise<UserQueryResult>
  end(): Promise<void>
}

export interface MysqlUserConnectionLike {
  query(options: { sql: string; rowsAsArray?: boolean }): Promise<[unknown, unknown]>
  execute(
    options: { sql: string; rowsAsArray?: boolean },
    values: unknown[]
  ): Promise<[unknown, unknown]>
  end(): Promise<void>
  on(event: string, listener: (...args: unknown[]) => void): unknown
}

export type CreateUserConnection = (options: ConnectionOptions) => Promise<MysqlUserConnectionLike>

/**
 * A connection as a database's own account (never root), limited to that database by its grants.
 * Statements with values go through `execute` (server-side placeholders), so a `?` inside a quoted
 * identifier is never mistaken for one.
 */
export async function connectUser(
  port: number,
  user: string,
  password: string,
  database: string,
  create: CreateUserConnection = createConnection as unknown as CreateUserConnection
): Promise<UserConnection> {
  const conn = await create({
    host: '127.0.0.1',
    port,
    user,
    password,
    database,
    multipleStatements: false,
    connectTimeout: 5000,
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: true,
    jsonStrings: true,
    // affectedRows counts matched rows, so an UPDATE that sets the same value still reports 1.
    flags: ['FOUND_ROWS']
  })
  let closed = false
  conn.on('error', () => {
    closed = true
  })
  conn.on('end', () => {
    closed = true
  })
  try {
    await conn.query({ sql: `SET SESSION max_statement_time = ${STATEMENT_TIMEOUT_S}` })
  } catch (err) {
    closed = true
    await conn.end().catch(() => {})
    throw err
  }
  return {
    async query(sql, params, opts) {
      if (closed) throw disconnected()
      const options = { sql, rowsAsArray: opts?.arrays === true }
      try {
        const [rows, fields] =
          params && params.length > 0
            ? await conn.execute(options, params)
            : await conn.query(options)
        return { rows, fields: Array.isArray(fields) ? (fields as { name: string }[]) : undefined }
      } catch (err) {
        if (isConnectionLoss(err)) {
          closed = true
          throw disconnected()
        }
        throw err
      }
    },
    async end() {
      if (closed) return
      closed = true
      await conn.end().catch(() => {})
    }
  }
}

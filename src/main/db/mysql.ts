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

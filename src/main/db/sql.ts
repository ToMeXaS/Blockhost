import { quoteIdent } from './names'

export interface Statement {
  sql: string
  params: unknown[]
}

const HOSTS = ['localhost', '127.0.0.1'] as const

export function createStatements(db: string, user: string, password: string): Statement[] {
  return [
    {
      sql: `CREATE DATABASE ${quoteIdent(db)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      params: []
    },
    ...HOSTS.map((h) => ({
      sql: `CREATE USER ?@'${h}' IDENTIFIED BY ?`,
      params: [user, password]
    })),
    {
      sql: `GRANT ALL PRIVILEGES ON ${quoteIdent(db)}.* TO ?@'localhost', ?@'127.0.0.1'`,
      params: [user, user]
    }
  ]
}

export function dropStatements(db: string, user: string): Statement[] {
  return [
    { sql: `DROP DATABASE IF EXISTS ${quoteIdent(db)}`, params: [] },
    ...HOSTS.map((h) => ({ sql: `DROP USER IF EXISTS ?@'${h}'`, params: [user] }))
  ]
}

export function passwordStatements(user: string, password: string): Statement[] {
  return HOSTS.map((h) => ({
    sql: `ALTER USER ?@'${h}' IDENTIFIED BY ?`,
    params: [user, password]
  }))
}

const MAX_CELL = 200

export function displayCell(v: unknown): string | null {
  if (v === null || v === undefined) return null
  if (Buffer.isBuffer(v)) return `(binary, ${v.length} bytes)`
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'Invalid date' : v.toISOString()
  const s = String(v)
  return s.length > MAX_CELL ? `${s.slice(0, MAX_CELL)}…` : s
}

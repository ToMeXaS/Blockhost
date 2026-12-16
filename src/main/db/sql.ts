import { quoteIdent } from './names'

export interface Statement {
  sql: string
  params: unknown[]
}

const HOSTS = ['localhost', '127.0.0.1'] as const

const CHARSET_RE = /^[a-z0-9_]{1,64}$/
const DEFAULT_CHARSET = 'utf8mb4'
const DEFAULT_COLLATION = 'utf8mb4_unicode_ci'

function createDatabaseStatement(db: string, charset: unknown, collation: unknown): Statement {
  // Character set names cannot be parameters; anything unexpected falls back to the default.
  const valid =
    typeof charset === 'string' &&
    typeof collation === 'string' &&
    CHARSET_RE.test(charset) &&
    CHARSET_RE.test(collation)
  const cs = valid ? charset : DEFAULT_CHARSET
  const co = valid ? collation : DEFAULT_COLLATION
  return { sql: `CREATE DATABASE ${quoteIdent(db)} CHARACTER SET ${cs} COLLATE ${co}`, params: [] }
}

function grantStatement(db: string, user: string): Statement {
  return {
    sql: `GRANT ALL PRIVILEGES ON ${quoteIdent(db)}.* TO ?@'localhost', ?@'127.0.0.1'`,
    params: [user, user]
  }
}

export function createStatements(db: string, user: string, password: string): Statement[] {
  return [
    createDatabaseStatement(db, DEFAULT_CHARSET, DEFAULT_COLLATION),
    ...HOSTS.map((h) => ({
      sql: `CREATE USER ?@'${h}' IDENTIFIED BY ?`,
      params: [user, password]
    })),
    grantStatement(db, user)
  ]
}

/** Empties a database by dropping and creating it again; the account is kept (or re-made). */
export function recreateStatements(
  db: string,
  user: string,
  password: string,
  charset: unknown,
  collation: unknown
): Statement[] {
  return [
    dropDatabaseStatement(db),
    createDatabaseStatement(db, charset, collation),
    ...HOSTS.map((h) => ({
      sql: `CREATE USER IF NOT EXISTS ?@'${h}' IDENTIFIED BY ?`,
      params: [user, password]
    })),
    grantStatement(db, user)
  ]
}

export function dropDatabaseStatement(db: string): Statement {
  return { sql: `DROP DATABASE IF EXISTS ${quoteIdent(db)}`, params: [] }
}

export function dropUserStatement(user: string, host: (typeof HOSTS)[number]): Statement {
  return { sql: `DROP USER IF EXISTS ?@'${host}'`, params: [user] }
}

export function dropStatements(db: string, user: string): Statement[] {
  return [dropDatabaseStatement(db), ...HOSTS.map((h) => dropUserStatement(user, h))]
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
  const s = typeof v === 'object' ? (JSON.stringify(v) ?? String(v)) : String(v)
  if (s.length <= MAX_CELL) return s
  const chars = Array.from(s)
  return chars.length > MAX_CELL ? `${chars.slice(0, MAX_CELL).join('')}…` : s
}

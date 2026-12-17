/** Staged row edits → parameterised statements. Shared by main (execution) and renderer (preview). */

export type DbValues = Record<string, string | null>

export type DbChange =
  | { op: 'update'; key: DbValues; values: DbValues }
  | { op: 'insert'; values: DbValues }
  | { op: 'delete'; key: DbValues }

export interface DbStatement {
  sql: string
  params: (string | null)[]
  /** UPDATE/DELETE must affect exactly one row. */
  expectOne: boolean
}

export function quoteName(name: string): string {
  return `\`${name.replace(/`/g, '``')}\``
}

function whereKey(key: DbValues): { sql: string; params: (string | null)[] } {
  const cols = Object.keys(key)
  if (cols.length === 0) throw new Error('A row key needs at least one column.')
  return {
    sql: cols.map((c) => `${quoteName(c)} = ?`).join(' AND '),
    params: cols.map((c) => key[c])
  }
}

export function buildChanges(table: string, changes: DbChange[]): DbStatement[] {
  const t = quoteName(table)
  return changes.map((ch) => {
    if (ch.op === 'delete') {
      const w = whereKey(ch.key)
      return { sql: `DELETE FROM ${t} WHERE ${w.sql} LIMIT 1`, params: w.params, expectOne: true }
    }
    if (ch.op === 'update') {
      const cols = Object.keys(ch.values)
      if (cols.length === 0) throw new Error('An update needs at least one value.')
      const w = whereKey(ch.key)
      return {
        sql: `UPDATE ${t} SET ${cols.map((c) => `${quoteName(c)} = ?`).join(', ')} WHERE ${w.sql} LIMIT 1`,
        params: [...cols.map((c) => ch.values[c]), ...w.params],
        expectOne: true
      }
    }
    const cols = Object.keys(ch.values)
    if (cols.length === 0)
      return { sql: `INSERT INTO ${t} () VALUES ()`, params: [], expectOne: false }
    return {
      sql: `INSERT INTO ${t} (${cols.map(quoteName).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      params: cols.map((c) => ch.values[c]),
      expectOne: false
    }
  })
}

function literal(v: string | null): string {
  if (v === null) return 'NULL'
  return `'${v.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`
}

/** Display only: placeholders outside backtick-quoted names are replaced by literals. */
export function previewSql(statements: DbStatement[]): string {
  return statements
    .map((s) => {
      let i = 0
      let inName = false
      let out = ''
      for (const ch of s.sql) {
        if (ch === '`') inName = !inName
        if (ch === '?' && !inName) out += literal(s.params[i++] ?? null)
        else out += ch
      }
      return `${out};`
    })
    .join('\n')
}

// Comments removed and whitespace collapsed, for looking at what a statement starts with.
// Executable comments (`/*! … */`, `/*!50000 … */`, MariaDB's `/*M!100100 … */`) run, so they
// are unwrapped to their content in 'unwrap' mode. A version-gated one may be ignored by the
// server, so 'strip' mode removes every block comment; callers check both readings.
// One linear pass: no regex backtracking.
function normalizeSql(sql: string, mode: 'unwrap' | 'strip'): string {
  const n = sql.length
  let out = ''
  let i = 0
  let depth = 0
  while (i < n) {
    const ch = sql[i]
    if (ch === '/' && sql[i + 1] === '*') {
      const found = sql.indexOf('*/', i + 2)
      const end = found === -1 ? n : found
      let j = i + 2
      if (sql[j] === 'M' && sql[j + 1] === '!') j += 2
      else if (sql[j] === '!') j += 1
      else j = -1
      if (j !== -1 && mode === 'unwrap') {
        // Scan the content in place so executable comments nested inside it unwrap too.
        while (j < n && sql[j] >= '0' && sql[j] <= '9') j++
        out += ' '
        depth++
        i = j
      } else {
        out += ' '
        i = end + 2
      }
    } else if (depth > 0 && ch === '*' && sql[i + 1] === '/') {
      out += ' '
      depth--
      i += 2
    } else if (ch === '#' || (ch === '-' && sql[i + 1] === '-')) {
      const nl = sql.indexOf('\n', i)
      out += ' '
      i = nl === -1 ? n : nl + 1
    } else {
      out += ch
      i++
    }
  }
  return out.replace(/\s+/g, ' ').trim()
}

const READ_WORDS = new Set(['select', 'show', 'describe', 'desc', 'explain', 'with', 'help'])

/** A convenience guard for the console's confirm step — not a security boundary. */
export function classifySql(sql: string): 'read' | 'write' {
  const isRead = (mode: 'unwrap' | 'strip'): boolean => {
    const s = normalizeSql(sql, mode).replace(/^\(+\s*/, '')
    const word = /^[A-Za-z]+/.exec(s)?.[0]?.toLowerCase()
    return !!word && READ_WORDS.has(word)
  }
  return isRead('unwrap') && isRead('strip') ? 'read' : 'write'
}

export function refusedReason(sql: string): string | null {
  const refuse = /^(drop|create(\s+or\s+replace)?)\s+(database|schema)\b/i
  return refuse.test(normalizeSql(sql, 'unwrap')) || refuse.test(normalizeSql(sql, 'strip'))
    ? 'Use Delete on the database card instead.'
    : null
}

/** A backwards scan: a regex like /[\s;]+$/ is quadratic on long inner whitespace runs. */
export function stripTrailingSemicolons(sql: string): string {
  let end = sql.length
  while (end > 0 && (sql[end - 1] === ';' || /\s/.test(sql[end - 1]))) end--
  return sql.slice(0, end).trim()
}

export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`)
}

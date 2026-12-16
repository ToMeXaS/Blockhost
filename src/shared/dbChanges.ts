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

/** Drops leading whitespace and comments; keeps `/*!` executable comments (they run). */
function stripLeading(sql: string): string {
  let s = sql
  for (;;) {
    const t = s.replace(/^\s+/, '')
    if (t.startsWith('--') || t.startsWith('#')) {
      const nl = t.indexOf('\n')
      s = nl === -1 ? '' : t.slice(nl + 1)
    } else if (t.startsWith('/*') && !t.startsWith('/*!')) {
      const end = t.indexOf('*/')
      s = end === -1 ? '' : t.slice(end + 2)
    } else return t
  }
}

const READ_WORDS = new Set(['select', 'show', 'describe', 'desc', 'explain', 'with', 'help'])

/** A convenience guard for the console's confirm step — not a security boundary. */
export function classifySql(sql: string): 'read' | 'write' {
  const s = stripLeading(sql).replace(/^\(+\s*/, '')
  const word = /^[A-Za-z]+/.exec(s)?.[0]?.toLowerCase()
  return word && READ_WORDS.has(word) ? 'read' : 'write'
}

export function refusedReason(sql: string): string | null {
  return /^(drop|create)\s+(database|schema)\b/i.test(stripLeading(sql))
    ? 'Use Delete on the database card instead.'
    : null
}

export function stripTrailingSemicolons(sql: string): string {
  return sql.replace(/[\s;]+$/, '').trim()
}

export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`)
}

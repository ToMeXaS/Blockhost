import type { DbChange, DbValues } from '../../../shared/dbChanges'
import type { DbColumnInfo, DbRowsPage } from '../../../shared/types'

export interface Staged {
  /** Edits to loaded rows, by row index in the current page. */
  edits: Record<number, DbValues>
  deleted: number[]
  /** Draft rows, newest first; only typed-in columns are present. */
  inserts: DbValues[]
}

export const EMPTY_STAGED: Staged = { edits: {}, deleted: [], inserts: [] }

const colIndex = (page: DbRowsPage, column: string) =>
  page.columns.findIndex((c) => c.name === column)

export function rowKey(page: DbRowsPage, row: number): Record<string, string> | null {
  if (!page.keyColumns) return null
  const key: Record<string, string> = {}
  for (const k of page.keyColumns) {
    const cell = page.rows[row]?.[colIndex(page, k)]
    if (!cell || cell.v === null || cell.truncated) return null
    key[k] = cell.v
  }
  return key
}

export const canEditRow = (page: DbRowsPage, row: number): boolean => rowKey(page, row) !== null

export function editCell(
  s: Staged,
  page: DbRowsPage,
  row: number,
  column: string,
  value: string | null
): Staged {
  if (!canEditRow(page, row) || colIndex(page, column) === -1) return s
  const original = page.rows[row]?.[colIndex(page, column)]
  const rowEdits = { ...(s.edits[row] ?? {}) }
  if (original && !original.truncated && original.v === value) delete rowEdits[column]
  else rowEdits[column] = value
  const edits = { ...s.edits }
  if (Object.keys(rowEdits).length === 0) delete edits[row]
  else edits[row] = rowEdits
  return { ...s, edits }
}

export function toggleDelete(s: Staged, page: DbRowsPage, row: number): Staged {
  if (!canEditRow(page, row)) return s
  return {
    ...s,
    deleted: s.deleted.includes(row) ? s.deleted.filter((r) => r !== row) : [...s.deleted, row]
  }
}

export const addInsert = (s: Staged): Staged => ({ ...s, inserts: [{}, ...s.inserts] })

export function editInsert(s: Staged, index: number, column: string, value: string | null): Staged {
  return { ...s, inserts: s.inserts.map((r, i) => (i === index ? { ...r, [column]: value } : r)) }
}

export const removeInsert = (s: Staged, index: number): Staged => ({
  ...s,
  inserts: s.inserts.filter((_, i) => i !== index)
})

export function changeCount(s: Staged): number {
  const edited = Object.keys(s.edits)
    .map(Number)
    .filter((r) => !s.deleted.includes(r))
  return s.deleted.length + edited.length + s.inserts.length
}

export function toChanges(s: Staged, page: DbRowsPage): DbChange[] {
  const out: DbChange[] = []
  for (const row of [...s.deleted].sort((a, b) => a - b)) {
    const key = rowKey(page, row)
    if (key) out.push({ op: 'delete', key })
  }
  for (const row of Object.keys(s.edits)
    .map(Number)
    .sort((a, b) => a - b)) {
    if (s.deleted.includes(row)) continue
    const key = rowKey(page, row)
    if (key) out.push({ op: 'update', key, values: s.edits[row] })
  }
  for (const values of [...s.inserts].reverse()) out.push({ op: 'insert', values })
  return out
}

/** Faint hint in a draft row's untouched cell: what the database fills in when it's left out. */
export const draftPlaceholder = (c: DbColumnInfo): string =>
  c.default ?? (c.extra.includes('auto_increment') ? 'auto' : c.nullable ? 'NULL' : '')

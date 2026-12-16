/** How many statements the SQL console remembers per database. */
export const HISTORY_MAX = 50

/** `list` with `sql` on top: newest first, no duplicates, at most HISTORY_MAX entries. */
export function addToHistory(list: readonly string[], sql: string): string[] {
  return [sql, ...list.filter((s) => s !== sql)].slice(0, HISTORY_MAX)
}

import type { DbCell, DbColumnInfo } from '../../../shared/types'

/** The value pretty-printed when it is a JSON object or array, else null. */
export function prettyJson(value: string): string | null {
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed !== null && typeof parsed === 'object' ? JSON.stringify(parsed, null, 2) : null
  } catch {
    return null
  }
}

/** Columns of a loaded row whose full value has to be fetched: cut off and not binary. */
export const columnsToFetch = (
  columns: Pick<DbColumnInfo, 'binary'>[],
  cells: DbCell[]
): number[] => columns.flatMap((c, j) => (cells[j]?.truncated && !c.binary ? [j] : []))

/** Height of a field's editor: one row per line, at most 12. */
export const editorRows = (text: string): number =>
  Math.min(12, Math.max(1, text.split(/\r\n?|\n/).length))

/**
 * A textarea turns CRLF (and lone CR) into LF, so its text is compared with the initial value
 * normalised the same way: opening a field and applying never rewrites its line breaks.
 * Starting from NULL (or an unset draft column), any text, even '', is a change.
 */
export const isUnchangedText = (text: string, initial: string | null): boolean =>
  initial !== null && text === initial.replace(/\r\n?/g, '\n')

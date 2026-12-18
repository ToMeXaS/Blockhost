import type { DbCell } from '../../../shared/types'

/** About what a cell shows before its ellipsis (320px of 13px monospace). */
const CELL_CHARS = 40

/**
 * How a cell is edited: in place with a one-line input, or in a larger floating textarea for
 * values the grid only shows the start of (cut off, or wider than the cell), or that span lines
 * (an input would drop the breaks).
 */
export const editorKind = (cell: DbCell): 'inline' | 'expanded' =>
  cell.truncated || (cell.v ?? '').length > CELL_CHARS || /[\r\n]/.test(cell.v ?? '')
    ? 'expanded'
    : 'inline'

/** Height of the expanded editor: one row per line, at least 3 and at most 12. */
export const editorRows = (text: string): number =>
  Math.min(12, Math.max(3, text.split(/\r\n?|\n/).length))

/**
 * A textarea turns CRLF (and lone CR) into LF, so its text is compared with the initial value
 * normalised the same way: opening a cell and applying never rewrites its line breaks.
 * Starting from NULL (or an unset draft column), any text, even '', is a change.
 */
export const isUnchangedText = (text: string, initial: string | null): boolean =>
  initial !== null && text === initial.replace(/\r\n?/g, '\n')

/** What the row-level menu item does: delete / keep a loaded row, or remove a draft. */
export type RowAction = 'delete' | 'keep' | 'remove'

export type CellMenuItem = 'edit' | 'null' | 'copy' | 'divider' | RowAction

/** The right-click menu for one cell, top to bottom. */
export function cellMenuItems(cell: {
  /** The value can be changed (existing editing rules). */
  editable: boolean
  nullable: boolean
  binary: boolean
  /** The value shown is NULL or unset (draft): nothing to copy. */
  isNull: boolean
  /** null when the row can't be deleted here (no usable key, read-only table). */
  rowAction: RowAction | null
}): CellMenuItem[] {
  const top: CellMenuItem[] = []
  if (cell.editable) top.push('edit')
  if (cell.editable && cell.nullable) top.push('null')
  if (!cell.binary && !cell.isNull) top.push('copy')
  if (!cell.rowAction) return top
  return top.length > 0 ? [...top, 'divider', cell.rowAction] : [cell.rowAction]
}

/** The next column (dir 1) or previous one (dir -1) that can be edited, or null if none. */
export function nextEditableColumn(
  from: number,
  dir: 1 | -1,
  count: number,
  canEdit: (column: number) => boolean
): number | null {
  for (let j = from + dir; j >= 0 && j < count; j += dir) if (canEdit(j)) return j
  return null
}

/** An editor's starting text: NULL as '', line breaks as the textarea will hold them (LF). */
export const editorSeed = (start: string | null): string => (start ?? '').replace(/\r\n?/g, '\n')

/**
 * Whether ending an edit stages its text. An editor the user never typed in stages nothing,
 * however it ended (so clicking or tabbing through a NULL cell keeps it NULL, and new rows keep
 * their defaults). After typing, starting from NULL any text counts, even ''; otherwise only a
 * real change does.
 */
export function shouldStage(end: {
  text: string
  start: string | null
  typed: boolean
  how: 'enter' | 'blur' | 'tab'
}): boolean {
  return end.typed && !isUnchangedText(end.text, end.start)
}

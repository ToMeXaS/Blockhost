import type { ReactNode } from 'react'
import type { DbCell } from '../../../../shared/types'
import { KeyIcon } from '../icons'
import { Td, Th, trClass } from '../ui'

export type CellState = 'changed' | 'new' | 'deleted' | undefined

export interface GridColumn {
  name: string
  type?: string
  key?: boolean
}

const ROW_TONES = {
  new: 'bg-ok-bg',
  deleted: 'bg-bad-bg line-through opacity-60'
} as const

function HeaderLabel({ column, dir }: { column: GridColumn; dir?: 'asc' | 'desc' }) {
  return (
    <span className="flex flex-col items-start gap-0.5">
      <span className="flex items-center gap-1.5 font-mono text-text-2">
        {column.name}
        {column.key && (
          <>
            <KeyIcon className="h-3.5 w-3.5 text-warn" />
            <span className="sr-only">(key)</span>
          </>
        )}
        {dir && <span className="text-accent">{dir === 'asc' ? '▲' : '▼'}</span>}
      </span>
      {column.type && <span className="text-[11px] font-normal text-faint">{column.type}</span>}
    </span>
  )
}

/** Presentational grid of database cells, shared by the Data tab and the SQL console. */
export function DataGrid({
  columns,
  rows,
  sort,
  onSort,
  selectedRow,
  onSelect,
  onEditStart,
  rowState,
  cellState,
  rowActions,
  editing,
  placeholder
}: {
  columns: GridColumn[]
  rows: DbCell[][]
  sort?: { column: string; dir: 'asc' | 'desc' } | null
  onSort?: (column: string) => void
  /** The row open beside the grid, highlighted. */
  selectedRow?: number | null
  onSelect?: (row: number, column: number) => void
  onEditStart?: (row: number, column: number) => void
  rowState?: (row: number) => 'deleted' | 'new' | undefined
  cellState?: (row: number, column: number) => 'changed' | undefined
  rowActions?: (row: number) => ReactNode
  /** Inline editor for one cell, rendered in place of its text. */
  editing?: { row: number; column: number; node: ReactNode } | null
  /** Faint hint shown instead of a cell that has no value yet (draft rows); undefined = none. */
  placeholder?: (row: number, column: number) => string | undefined
}) {
  return (
    // Its own scroll box (both axes) so the header can stick while the rows scroll.
    <div className="max-h-[calc(100vh-300px)] overflow-auto rounded-btn border border-border-soft">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10">
          <tr>
            {columns.map((c, j) => {
              const dir = sort?.column === c.name ? sort.dir : undefined
              return (
                <Th
                  key={`${j}:${c.name}`}
                  plain
                  className="whitespace-nowrap align-bottom"
                  aria-sort={
                    dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined
                  }
                >
                  {onSort ? (
                    <button
                      type="button"
                      onClick={() => onSort(c.name)}
                      className="text-left transition-colors hover:text-text"
                      title="Sort by this column"
                    >
                      <HeaderLabel column={c} dir={dir} />
                    </button>
                  ) : (
                    <HeaderLabel column={c} dir={dir} />
                  )}
                </Th>
              )
            })}
            {rowActions && <Th className="w-10" aria-label="Row actions" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const state = rowState?.(i)
            const isSelected = selectedRow === i
            // Draft and deleted rows keep their tone; the accent bar marks them as selected.
            const tone = state ? ROW_TONES[state] : isSelected ? 'bg-panel-2' : ''
            return (
              <tr
                key={i}
                aria-selected={onSelect ? isSelected : undefined}
                className={`${trClass} group ${tone} ${isSelected ? 'shadow-[inset_3px_0_0_var(--color-accent)]' : ''}`}
              >
                {row.map((cell, j) => {
                  const isEditing = editing?.row === i && editing.column === j
                  const changed = cellState?.(i, j) === 'changed'
                  const hint = placeholder?.(i, j)
                  return (
                    <Td
                      key={j}
                      title={isEditing ? undefined : (hint ?? cell.v ?? 'NULL')}
                      tabIndex={onSelect ? 0 : undefined}
                      onClick={() => onSelect?.(i, j)}
                      onDoubleClick={() => onEditStart?.(i, j)}
                      onKeyDown={(e) => {
                        // Keys typed into an inline editor inside the cell aren't for the grid.
                        if (!onSelect || e.target !== e.currentTarget) return
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onSelect(i, j)
                        } else if (e.key === 'F2') {
                          e.preventDefault()
                          onEditStart?.(i, j)
                        }
                      }}
                      className={`max-w-[320px] cursor-default truncate font-mono text-[13px] whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${changed ? 'bg-warn-bg' : ''}`}
                    >
                      {isEditing ? (
                        editing.node
                      ) : hint !== undefined ? (
                        <span className="text-faint">{hint}</span>
                      ) : cell.v === null ? (
                        <span className="text-faint italic">NULL</span>
                      ) : cell.truncated ? (
                        `${cell.v}…`
                      ) : (
                        cell.v
                      )}
                    </Td>
                  )
                })}
                {rowActions && (
                  <Td className="w-10 px-1 py-1">
                    <span className="flex justify-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                      {rowActions(i)}
                    </span>
                  </Td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

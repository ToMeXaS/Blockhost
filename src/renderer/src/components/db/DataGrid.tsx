import { useEffect, useRef, type ReactNode } from 'react'
import type { DbCell } from '../../../../shared/types'
import { KeyIcon } from '../icons'
import { wheelToHorizontal } from '../../lib/gridWheel'
import { Td, Th, trClass } from '../ui'

export type CellState = 'changed' | 'new' | 'deleted' | undefined

export interface GridColumn {
  name: string
  type?: string
  key?: boolean
}

/** Sticky first column; cells need their own opaque background to cover what scrolls under. */
const PIN = 'sticky'
/** Marks the last pinned column as the edge of the frozen area. */
const PIN_EDGE = 'border-r border-border-soft shadow-[2px_0_4px_-2px_rgba(0,0,0,0.5)]'
/** Fixed width of the leading row-actions column; the key column pins right after it. */
const ACTIONS_W = 40
const actionsStyle = { left: 0, width: ACTIONS_W, minWidth: ACTIONS_W, maxWidth: ACTIONS_W }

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
  const boxRef = useRef<HTMLDivElement>(null)
  // A leading key column stays pinned while the rest scrolls sideways.
  const pinFirst = columns[0]?.key === true
  const keyLeft = rowActions ? ACTIONS_W : 0
  const keyStyle = { left: keyLeft }
  const actionsEdge = rowActions && !pinFirst ? PIN_EDGE : ''

  // Native listener: React's onWheel is passive and can't preventDefault.
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const onWheel = (e: WheelEvent) => {
      const delta = wheelToHorizontal({
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        overHeader: e.target instanceof Element && e.target.closest('thead') !== null,
        canScrollX: box.scrollWidth > box.clientWidth,
        canScrollY: box.scrollHeight > box.clientHeight,
        clientWidth: box.clientWidth
      })
      if (delta === null) return
      const before = box.scrollLeft
      box.scrollLeft += delta
      // At either edge, let the page scroll instead.
      if (box.scrollLeft !== before) e.preventDefault()
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => box.removeEventListener('wheel', onWheel)
  }, [])

  return (
    // Its own scroll box (both axes) so the header can stick while the rows scroll.
    <div
      ref={boxRef}
      className="grid-scroll max-h-[calc(100vh-300px)] overflow-auto rounded-btn border border-border-soft"
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10">
          <tr>
            {rowActions && (
              <Th
                className={`${PIN} z-10 px-1 ${actionsEdge}`}
                style={actionsStyle}
                aria-label="Row actions"
              />
            )}
            {columns.map((c, j) => {
              const dir = sort?.column === c.name ? sort.dir : undefined
              return (
                <Th
                  key={`${j}:${c.name}`}
                  plain
                  className={`whitespace-nowrap align-bottom ${pinFirst && j === 0 ? `${PIN} z-10 ${PIN_EDGE}` : ''}`}
                  style={pinFirst && j === 0 ? keyStyle : undefined}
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
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const state = rowState?.(i)
            const isSelected = selectedRow === i
            // Draft and deleted rows keep their tone; the accent bar marks them as selected.
            const tone = state ? ROW_TONES[state] : isSelected ? 'bg-panel-2' : ''
            // Pinned cells repeat the row's tint, since the row's own background is see-through.
            const pinTone = state
              ? state === 'new'
                ? 'bg-ok-bg'
                : 'bg-bad-bg'
              : isSelected
                ? 'bg-panel-2'
                : 'bg-panel group-hover:bg-panel-2'
            return (
              <tr
                key={i}
                aria-selected={onSelect ? isSelected : undefined}
                className={`${trClass} group ${tone} ${isSelected ? 'shadow-[inset_3px_0_0_var(--color-accent)]' : ''}`}
              >
                {rowActions && (
                  <Td
                    className={`${PIN} z-[5] px-1 py-1 ${pinTone} ${pinFirst ? '' : PIN_EDGE} ${isSelected ? 'shadow-[inset_3px_0_0_var(--color-accent)]' : ''}`}
                    style={actionsStyle}
                  >
                    <span className="flex justify-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                      {rowActions(i)}
                    </span>
                  </Td>
                )}
                {row.map((cell, j) => {
                  const isEditing = editing?.row === i && editing.column === j
                  const changed = cellState?.(i, j) === 'changed'
                  const hint = placeholder?.(i, j)
                  return (
                    <Td
                      key={j}
                      style={pinFirst && j === 0 ? keyStyle : undefined}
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
                      className={`max-w-[320px] cursor-default truncate font-mono text-[13px] whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${pinFirst && j === 0 ? `${PIN} z-[5] ${PIN_EDGE} ${changed ? 'bg-warn-bg' : pinTone}` : changed ? 'bg-warn-bg' : ''}`}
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
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

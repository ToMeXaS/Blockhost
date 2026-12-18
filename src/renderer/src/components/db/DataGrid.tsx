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
const keyStyle = { left: 0 }

/** Whether the nearest scrolling ancestor of `el` can still scroll down (dy > 0) or up. */
function ancestorCanScroll(el: HTMLElement, dy: number): boolean {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (!/(auto|scroll)/.test(getComputedStyle(p).overflowY)) continue
    if (p.scrollHeight <= p.clientHeight) continue
    return dy > 0 ? p.scrollTop + p.clientHeight < p.scrollHeight - 1 : p.scrollTop > 0
  }
  const doc = document.scrollingElement
  if (!doc) return false
  return dy > 0 ? doc.scrollTop + doc.clientHeight < doc.scrollHeight - 1 : doc.scrollTop > 0
}

const ROW_TONES = {
  new: 'bg-ok-bg',
  deleted: 'bg-bad-bg line-through opacity-60'
} as const

function HeaderLabel({ column, dir }: { column: GridColumn; dir?: 'asc' | 'desc' }) {
  return (
    <span className="flex items-center gap-1.5 font-mono text-sm font-medium text-text-2">
      {column.name}
      {column.key && (
        <>
          <KeyIcon className="h-3.5 w-3.5 text-warn" />
          <span className="sr-only">(key)</span>
        </>
      )}
      {dir && <span className="text-accent">{dir === 'asc' ? '▲' : '▼'}</span>}
    </span>
  )
}

/** Presentational grid of database cells, shared by the Data tab and the SQL console. */
export function DataGrid({
  columns,
  rows,
  sort,
  onSort,
  onEditStart,
  canEditCell,
  onCellMenu,
  rowState,
  cellState,
  editing,
  placeholder
}: {
  columns: GridColumn[]
  rows: DbCell[][]
  sort?: { column: string; dir: 'asc' | 'desc' } | null
  onSort?: (column: string) => void
  /** Click, Enter or F2 on a cell; `cell` anchors editors that float over it. */
  onEditStart?: (row: number, column: number, cell: HTMLElement) => void
  /** Whether a click on the cell edits it (text cursor); otherwise it only takes focus. */
  canEditCell?: (row: number, column: number) => boolean
  /** Right-click (at the pointer) or Shift+F10 / the menu key (under the cell). */
  onCellMenu?: (
    row: number,
    column: number,
    at: { x: number; y: number },
    cell: HTMLElement
  ) => void
  rowState?: (row: number) => 'deleted' | 'new' | undefined
  cellState?: (row: number, column: number) => 'changed' | undefined
  /** The cell being edited: outlined, with `node` laid over its text (null: nothing over it). */
  editing?: { row: number; column: number; node: ReactNode } | null
  /** Faint hint shown instead of a cell that has no value yet (draft rows); undefined = none. */
  placeholder?: (row: number, column: number) => string | undefined
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  // A leading key column stays pinned while the rest scrolls sideways.
  const pinFirst = columns[0]?.key === true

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
        canScrollPage: ancestorCanScroll(box, e.deltaY),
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
      // relative: screen-reader-only text inside is clipped here instead of growing the page.
      // overscroll-x-contain: a sideways swipe past the end doesn't carry on to the page.
      className="grid-scroll relative max-h-[calc(100vh-300px)] overflow-auto overscroll-x-contain rounded-btn border border-border-soft"
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead className="sticky top-0 z-10">
          <tr>
            {columns.map((c, j) => {
              const dir = sort?.column === c.name ? sort.dir : undefined
              return (
                <Th
                  key={`${j}:${c.name}`}
                  plain
                  className={`h-14 py-3! text-sm! whitespace-nowrap align-bottom ${pinFirst && j === 0 ? `${PIN} z-10 ${PIN_EDGE}` : ''}`}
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
                      title={c.type ? `${c.type} · Click to sort` : 'Click to sort'}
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
            const tone = state ? ROW_TONES[state] : ''
            // Pinned cells repeat the row's tint, since the row's own background is see-through.
            const pinTone = state
              ? state === 'new'
                ? 'bg-ok-bg'
                : 'bg-bad-bg'
              : 'bg-panel group-hover:bg-panel-2'
            return (
              <tr key={i} className={`${trClass} group ${tone}`}>
                {row.map((cell, j) => {
                  const isEditing = editing?.row === i && editing.column === j
                  const changed = cellState?.(i, j) === 'changed'
                  const hint = placeholder?.(i, j)
                  const pinned = pinFirst && j === 0
                  return (
                    <Td
                      key={j}
                      style={pinned ? keyStyle : undefined}
                      title={isEditing ? undefined : (hint ?? cell.v ?? 'NULL')}
                      tabIndex={onEditStart ? 0 : undefined}
                      onClick={(e) => onEditStart?.(i, j, e.currentTarget)}
                      onContextMenu={(e) => {
                        if (!onCellMenu) return
                        e.preventDefault()
                        onCellMenu(i, j, { x: e.clientX, y: e.clientY }, e.currentTarget)
                      }}
                      onKeyDown={(e) => {
                        // Keys typed into an editor inside the cell aren't for the grid.
                        if (e.target !== e.currentTarget) return
                        if (onEditStart && (e.key === 'Enter' || e.key === 'F2')) {
                          e.preventDefault()
                          onEditStart(i, j, e.currentTarget)
                        } else if (
                          onCellMenu &&
                          (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))
                        ) {
                          e.preventDefault()
                          const r = e.currentTarget.getBoundingClientRect()
                          onCellMenu(i, j, { x: r.left, y: r.bottom }, e.currentTarget)
                        }
                      }}
                      // A pinned cell is already positioned (sticky) for the editor laid over it.
                      className={`max-w-[320px] truncate font-mono text-[13px] whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${canEditCell?.(i, j) ? 'cursor-text' : 'cursor-default'} ${isEditing ? `outline outline-2 -outline-offset-2 outline-accent ${pinned ? '' : 'relative'}` : ''} ${pinned ? `${PIN} z-[5] ${PIN_EDGE} ${changed ? 'bg-warn-bg' : pinTone}` : changed ? 'bg-warn-bg' : ''}`}
                    >
                      {hint !== undefined ? (
                        <span className="text-faint">{hint}</span>
                      ) : cell.v === null ? (
                        <span className="text-faint italic">NULL</span>
                      ) : cell.truncated ? (
                        `${cell.v}…`
                      ) : (
                        cell.v
                      )}
                      {isEditing && editing.node}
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

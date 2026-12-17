import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { DbChange } from '../../../../shared/dbChanges'
import type { DatabaseInfo, DbCell, DbRowsPage, DbRowsQuery } from '../../../../shared/types'
import { api, errorMessage } from '../../lib/api'
import { formatCount } from '../../lib/format'
import {
  addInsert,
  canEditRow,
  changeCount,
  draftPlaceholder,
  editCell,
  editInsert,
  EMPTY_STAGED,
  removeInsert,
  rowKey,
  toChanges,
  toggleDelete,
  type Staged
} from '../../lib/stagedChanges'
import { ConfirmDialog } from '../ConfirmDialog'
import { CloseIcon, PlusIcon, RestartIcon, SearchIcon, TrashIcon } from '../icons'
import { useToast } from '../Toaster'
import { Button, ErrorText, inputClass, Notice } from '../ui'
import { DataGrid } from './DataGrid'
import { RUNNING_WARNING } from './copy'
import { RowPanel } from './RowPanel'
import { SaveChangesDialog } from './SaveChangesDialog'

const PAGE_SIZES: DbRowsQuery['limit'][] = [25, 50, 100, 250]
/** Remembered for the session, across tables. */
let lastLimit: DbRowsQuery['limit'] = 50

const SEARCH_DEBOUNCE_MS = 300
const SEARCH_MAX = 200
const unsaved = (n: number) => `${n} unsaved ${n === 1 ? 'change' : 'changes'}`
const selectClass =
  'h-9 rounded-btn border border-border-strong bg-sidebar px-2 text-sm text-text outline-none transition-colors focus:border-accent'
const iconButtonClass =
  'inline-flex h-7 w-7 items-center justify-center rounded-btn text-muted transition-colors hover:bg-panel hover:text-text disabled:cursor-not-allowed disabled:opacity-50'
/** Matches the per-save limit enforced by the main process. */
const MAX_CHANGES = 1000

/** A cell position: in a draft row (index into `staged.inserts`) or a loaded row (page index). */
interface Pos {
  draft: boolean
  row: number
  column: number
}

/** One cell's inline editor. Enter or leaving the field applies; Escape cancels. */
function InlineEditor({
  initial,
  onCommit,
  onClose
}: {
  initial: string
  onCommit: (value: string) => void
  onClose: () => void
}) {
  const [text, setText] = useState(initial)
  // Only typing changes the value, so opening a NULL cell and leaving it doesn't stage ''.
  const typed = useRef(false)
  const closed = useRef(false)
  const finish = (commit: boolean, e?: KeyboardEvent<HTMLInputElement>) => {
    if (closed.current) return
    closed.current = true
    if (commit && typed.current) onCommit(text)
    onClose()
    // Back to the cell, so keyboard users keep their place.
    const cell = e?.currentTarget.closest('td')
    cell?.focus()
  }
  return (
    <input
      autoFocus
      className={inputClass + ' h-7 py-0 font-mono text-[13px]'}
      value={text}
      aria-label="Cell value"
      onChange={(e) => {
        typed.current = true
        setText(e.target.value)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return
        // Enter that confirms an IME composition belongs to the composition.
        if (e.nativeEvent.isComposing) return
        e.preventDefault()
        e.stopPropagation()
        finish(e.key === 'Enter', e)
      }}
      onBlur={() => finish(true)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    />
  )
}

/** One table's rows: sort, search, page size and paging, plus staged edits saved together. */
export function DataTab({
  database,
  table,
  serverRunning,
  onDirtyChange
}: {
  database: DatabaseInfo
  table: string
  serverRunning: boolean
  onDirtyChange: (n: number) => void
}) {
  const [query, setQuery] = useState<DbRowsQuery>(() => ({ offset: 0, limit: lastLimit }))
  const [searchText, setSearchText] = useState('')
  const [searchColumn, setSearchColumn] = useState('')
  const [page, setPage] = useState<DbRowsPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  /** The row open in the row panel; `column` is the cell it was opened from. */
  const [selected, setSelected] = useState<Pos | null>(null)
  const [editing, setEditing] = useState<Pos | null>(null)
  const [staged, setStaged] = useState<Staged>(EMPTY_STAGED)
  /** A reload waiting for "Discard unsaved changes?". */
  const [pendingReload, setPendingReload] = useState<(() => void) | null>(null)
  /** The changes in the open Save dialog, frozen when it opened: exactly what's previewed is saved. */
  const [saveChanges, setSaveChanges] = useState<DbChange[] | null>(null)
  const toast = useToast()
  const gridBox = useRef<HTMLDivElement>(null)

  const changes = changeCount(staged)
  useEffect(() => onDirtyChange(changes), [changes, onDirtyChange])
  useEffect(() => {
    lastLimit = query.limit
  }, [query.limit])

  /** Runs a reload, once the user agrees to drop staged changes (they belong to this page). */
  const guardReload = (reload: () => void) => {
    if (changes > 0) setPendingReload(() => reload)
    else reload()
  }
  const requestQuery = (next: DbRowsQuery) => guardReload(() => setQuery(next))
  // The debounced search reads the latest of these without restarting its timer.
  const latest = useRef({ query, requestQuery })
  latest.current = { query, requestQuery }

  useEffect(() => {
    // Whitespace-only counts as no search; otherwise the term is sent as typed.
    const term = searchText.trim() ? searchText : ''
    const timer = setTimeout(() => {
      const { query: q, requestQuery: request } = latest.current
      const search = term ? { term, column: searchColumn || undefined } : undefined
      if (q.search?.term === search?.term && q.search?.column === search?.column) return
      request({ ...q, offset: 0, search })
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [searchText, searchColumn])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    api
      .dbRows(database.id, table, query)
      .then((p) => {
        if (!alive) return
        // Rows were deleted since the last page: jump to the last page that still exists.
        const lastPage = Math.floor((p.total - 1) / query.limit) * query.limit
        if (p.rows.length === 0 && p.total > 0 && query.offset > lastPage) {
          setQuery((q) => ({ ...q, offset: lastPage }))
          return
        }
        setPage(p)
        // Positions and staged edits refer to the old rows.
        setSelected(null)
        setEditing(null)
        setStaged(EMPTY_STAGED)
        setLoading(false)
      })
      .catch((err) => {
        if (!alive) return
        // The last page stays on screen under the error.
        setError(errorMessage(err))
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [database.id, table, query, attempt])

  const sortBy = (column: string) => {
    const dir = query.sort?.column === column ? query.sort.dir : undefined
    const sort =
      dir === undefined
        ? { column, dir: 'asc' as const }
        : dir === 'asc'
          ? { column, dir: 'desc' as const }
          : undefined
    requestQuery({ ...query, offset: 0, sort })
  }

  /** Grid row `i` → its draft or loaded row: drafts come first. */
  const fromGrid = (i: number, column: number): Pos =>
    i < staged.inserts.length
      ? { draft: true, row: i, column }
      : { draft: false, row: i - staged.inserts.length, column }
  const toGrid = (p: Pos) => (p.draft ? p.row : p.row + staged.inserts.length)

  /** What the grid shows: draft rows, then loaded rows with staged values in place. */
  const gridRows = useMemo<DbCell[][]>(() => {
    if (!page) return []
    const drafts = staged.inserts.map((values) =>
      page.columns.map((c) => ({ v: values[c.name] ?? null }))
    )
    const loaded = page.rows.map((row, r) => {
      const edits = staged.edits[r]
      if (!edits) return row
      return row.map((cell, j) => {
        const name = page.columns[j].name
        return name in edits ? { v: edits[name] } : cell
      })
    })
    return [...drafts, ...loaded]
  }, [page, staged])

  const editable = !!page && page.keyColumns !== null
  const isDeleted = (p: Pos) => !p.draft && staged.deleted.includes(p.row)
  /**
   * Whether this cell's value can be changed (inline or in the panel). Not while a page loads:
   * the rows on screen are about to be replaced, and staged edits with them.
   */
  const canEdit = (p: Pos) =>
    !loading &&
    !!page &&
    editable &&
    !page.columns[p.column].binary &&
    (p.draft || (canEditRow(page, p.row) && !isDeleted(p)))

  const applyValue = (p: Pos, value: string | null) => {
    if (!page) return
    const column = page.columns[p.column].name
    setStaged((s) =>
      p.draft ? editInsert(s, p.row, column, value) : editCell(s, page, p.row, column, value)
    )
  }

  const startEdit = (i: number, column: number) => {
    const p = fromGrid(i, column)
    if (!canEdit(p)) return
    // The grid shows only the start of a long value, and a one-line input would drop line
    // breaks: edit those in the row panel instead.
    const cell = gridRows[i]?.[column]
    if (cell?.truncated || /[\r\n]/.test(cell?.v ?? '')) setSelected(p)
    else setEditing(p)
  }

  /** Drafts are about to be added or removed: positions in drafts would point at other rows. */
  const dropDraftPositions = () => {
    setSelected((p) => (p?.draft ? null : p))
    setEditing((p) => (p?.draft ? null : p))
  }

  const discardAll = () => {
    dropDraftPositions()
    setEditing(null)
    setStaged(EMPTY_STAGED)
  }

  const rowActions = (i: number) => {
    if (!page) return null
    const p = fromGrid(i, 0)
    if (p.draft)
      return (
        <button
          type="button"
          className={iconButtonClass}
          aria-label="Remove new row"
          title="Remove new row"
          disabled={loading}
          onClick={() => {
            dropDraftPositions()
            setStaged((s) => removeInsert(s, p.row))
          }}
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      )
    if (!canEditRow(page, p.row)) return null
    const deleted = isDeleted(p)
    return (
      <button
        type="button"
        className={iconButtonClass}
        aria-label={deleted ? 'Keep row' : 'Delete row'}
        title={deleted ? 'Keep row' : 'Delete row'}
        disabled={loading}
        onClick={() => {
          if (!deleted) setEditing((e) => (e && !e.draft && e.row === p.row ? null : e))
          setStaged((s) => toggleDelete(s, page, p.row))
        }}
      >
        {deleted ? <RestartIcon className="h-3.5 w-3.5" /> : <TrashIcon className="h-3.5 w-3.5" />}
      </button>
    )
  }

  const errorBlock = error && (
    <div className="space-y-2">
      <ErrorText>{error}</ErrorText>
      <Button
        size="sm"
        disabled={loading}
        onClick={() => guardReload(() => setAttempt((a) => a + 1))}
      >
        Try again
      </Button>
    </div>
  )

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[200px] flex-1">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-faint" />
        <input
          className={`${inputClass} pl-9`}
          placeholder="Search rows…"
          aria-label="Search rows"
          maxLength={SEARCH_MAX}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />
      </div>
      <label className="flex items-center gap-1.5 text-[13px] text-muted">
        in:
        <select
          className={`${selectClass} max-w-[200px] font-mono`}
          value={searchColumn}
          onChange={(e) => setSearchColumn(e.target.value)}
        >
          <option value="">All columns</option>
          {page?.columns
            .filter((c) => !c.binary)
            .map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
        </select>
      </label>
      <select
        className={selectClass}
        aria-label="Rows per page"
        value={query.limit}
        onChange={(e) => {
          const limit = Number(e.target.value) as DbRowsQuery['limit']
          requestQuery({ ...query, offset: 0, limit })
        }}
      >
        {PAGE_SIZES.map((n) => (
          <option key={n} value={n}>
            {n} / page
          </option>
        ))}
      </select>
      {editable && (
        <Button
          size="sm"
          disabled={loading}
          onClick={() => {
            dropDraftPositions()
            setStaged(addInsert)
          }}
        >
          <PlusIcon className="h-4 w-4" />
          Add row
        </Button>
      )}
    </div>
  )

  const discardDialog = pendingReload && (
    <ConfirmDialog
      title={`Discard ${unsaved(changes)}?`}
      body="Your edits to this page haven't been saved."
      confirmLabel="Discard"
      danger
      onConfirm={() => {
        discardAll()
        setPendingReload(null)
        pendingReload()
      }}
      onCancel={() => {
        setPendingReload(null)
        // Put the search box back to what the rows on screen were searched for.
        setSearchText(query.search?.term ?? '')
        setSearchColumn(query.search?.column ?? '')
      }}
    />
  )

  if (!page) {
    return (
      <div className="space-y-3">
        {toolbar}
        {errorBlock || <p className="text-sm text-faint">Loading…</p>}
      </div>
    )
  }

  const save = async (list: DbChange[]) => {
    const r = await api.dbApply(database.id, table, list)
    toast.success(`Saved ${r.applied} change${r.applied === 1 ? '' : 's'}`)
    setSaveChanges(null)
    setStaged(EMPTY_STAGED)
    setSelected(null)
    setEditing(null)
    setAttempt((a) => a + 1)
  }

  const first = page.offset + 1
  const last = page.offset + page.rows.length
  const empty = page.total === 0 && page.rows.length === 0 && staged.inserts.length === 0
  const sel =
    selected && (selected.draft ? selected.row < staged.inserts.length : page.rows[selected.row])
      ? selected
      : null
  const selKey = sel && !sel.draft ? rowKey(page, sel.row) : null
  const tooMany = changes > MAX_CHANGES
  /** Closes the row panel and puts focus back on the cell it was opened from. */
  const closeRow = () => {
    if (!sel) return
    const i = toGrid(sel)
    setSelected(null)
    const tr = gridBox.current?.querySelectorAll('tbody tr')[i]
    const cell = tr?.querySelectorAll('td')[sel.column]
    if (cell instanceof HTMLElement) cell.focus()
  }

  return (
    <div className="space-y-3">
      {toolbar}
      {page.keyColumns === null && (
        <Notice tone="info">
          This table has no primary or unique key, so rows can&apos;t be edited safely here. You can
          still change it from the SQL tab.
        </Notice>
      )}
      {errorBlock}
      {serverRunning && changes > 0 && <Notice tone="warn">{RUNNING_WARNING}</Notice>}
      {empty && !error ? (
        <p className="text-sm text-faint">
          {query.search ? 'No rows match.' : 'This table is empty.'}
        </p>
      ) : (
        !empty && (
          <>
            <div
              className="flex items-start gap-4"
              onKeyDown={(e) => {
                // Editors inside handle their own Escape first.
                if (e.key !== 'Escape' || e.defaultPrevented || !sel) return
                e.preventDefault()
                closeRow()
              }}
            >
              <div
                ref={gridBox}
                className={`min-w-0 flex-1 transition-opacity ${loading ? 'opacity-60' : ''}`}
              >
                <DataGrid
                  columns={page.columns}
                  rows={gridRows}
                  sort={query.sort}
                  onSort={sortBy}
                  selectedRow={sel && toGrid(sel)}
                  onSelect={(i, column) => setSelected(fromGrid(i, column))}
                  onEditStart={startEdit}
                  editing={
                    editing && {
                      row: toGrid(editing),
                      column: editing.column,
                      node: (
                        <InlineEditor
                          initial={gridRows[toGrid(editing)]?.[editing.column]?.v ?? ''}
                          onCommit={(v) => applyValue(editing, v)}
                          onClose={() => setEditing(null)}
                        />
                      )
                    }
                  }
                  rowState={(i) => {
                    const p = fromGrid(i, 0)
                    return p.draft ? 'new' : isDeleted(p) ? 'deleted' : undefined
                  }}
                  cellState={(i, j) => {
                    const p = fromGrid(i, j)
                    return !p.draft && page.columns[j].name in (staged.edits[p.row] ?? {})
                      ? 'changed'
                      : undefined
                  }}
                  placeholder={(i, j) => {
                    const p = fromGrid(i, j)
                    const column = page.columns[j]
                    return p.draft && !(column.name in staged.inserts[p.row])
                      ? draftPlaceholder(column)
                      : undefined
                  }}
                  rowActions={editable ? rowActions : undefined}
                />
              </div>
              {sel && (
                <RowPanel
                  key={`${sel.draft ? 'new' : 'row'}:${sel.row}`}
                  title={sel.draft ? 'New row' : `Row ${sel.row + 1}`}
                  columns={page.columns}
                  cells={gridRows[toGrid(sel)]}
                  source={sel.draft ? null : page.rows[sel.row]}
                  loadFull={
                    selKey ? (column) => api.dbCell(database.id, table, selKey, column) : null
                  }
                  changed={(j) =>
                    !sel.draft && page.columns[j].name in (staged.edits[sel.row] ?? {})
                  }
                  placeholder={(j) =>
                    sel.draft && !(page.columns[j].name in staged.inserts[sel.row])
                      ? draftPlaceholder(page.columns[j])
                      : undefined
                  }
                  canEdit={(j) => canEdit({ ...sel, column: j })}
                  onApply={(j, v) => applyValue({ ...sel, column: j }, v)}
                  onClose={closeRow}
                />
              )}
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] text-muted">
                {page.rows.length > 0
                  ? `Rows ${formatCount(first)}–${formatCount(last)} of ${formatCount(page.total)}`
                  : 'No rows'}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={loading || query.offset === 0}
                  onClick={() =>
                    requestQuery({ ...query, offset: Math.max(0, query.offset - query.limit) })
                  }
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  disabled={loading || query.offset + query.limit >= page.total}
                  onClick={() => requestQuery({ ...query, offset: query.offset + query.limit })}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )
      )}
      {changes > 0 && (
        <div className="sticky bottom-0 mt-3 flex items-center justify-between rounded-btn border border-border-strong bg-panel-2 px-3 py-2">
          <span className="text-sm text-text-2">
            {unsaved(changes)}
            {tooMany && (
              <span className="ml-2 text-warn">
                Save at most {formatCount(MAX_CHANGES)} changes at a time.
              </span>
            )}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={discardAll}>
              Discard
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={loading || tooMany}
              onClick={() => setSaveChanges(toChanges(staged, page))}
            >
              Save…
            </Button>
          </div>
        </div>
      )}
      {discardDialog}
      {saveChanges && (
        <SaveChangesDialog
          table={table}
          changes={saveChanges}
          serverRunning={serverRunning}
          onSave={() => save(saveChanges)}
          onCancel={() => setSaveChanges(null)}
        />
      )}
    </div>
  )
}

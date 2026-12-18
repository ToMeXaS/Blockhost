import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { DbChange } from '../../../../shared/dbChanges'
import type { DatabaseInfo, DbCell, DbRowsPage, DbRowsQuery } from '../../../../shared/types'
import { api, errorMessage } from '../../lib/api'
import {
  cellMenuItems,
  editorKind,
  nextEditableColumn,
  shouldStage,
  type CellMenuItem,
  type RowAction
} from '../../lib/cellEdit'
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
import {
  CloseIcon,
  CopyIcon,
  PencilIcon,
  PlusIcon,
  RestartIcon,
  SearchIcon,
  TrashIcon
} from '../icons'
import { useToast } from '../Toaster'
import { Button, ErrorText, inputClass, Notice, Select } from '../ui'
import { ExpandedEditor, InlineEditor, type EditEnd } from './CellEditors'
import { ContextMenu, type ContextMenuEntry } from './ContextMenu'
import { DataGrid } from './DataGrid'
import { RUNNING_WARNING } from './copy'
import { SaveChangesDialog } from './SaveChangesDialog'

const PAGE_SIZES: DbRowsQuery['limit'][] = [25, 50, 100, 250]
/** Remembered for the session, across tables. */
let lastLimit: DbRowsQuery['limit'] = 50

const SEARCH_DEBOUNCE_MS = 300
const SEARCH_MAX = 200
const unsaved = (n: number) => `${n} unsaved ${n === 1 ? 'change' : 'changes'}`
/** Matches the per-save limit enforced by the main process. */
const MAX_CHANGES = 1000

/** A cell position: in a draft row (index into `staged.inserts`) or a loaded row (page index). */
interface Pos {
  draft: boolean
  row: number
  column: number
}

/** The cell being edited. `start` is its full value (null: NULL / unset draft column). */
type Editing =
  | { pos: Pos; kind: 'inline'; start: string | null }
  | {
      pos: Pos
      kind: 'expanded'
      /** The cell the floating editor sits over. */
      anchor: HTMLElement
      /** undefined while the full value of a cut-off cell is loading. */
      start: string | null | undefined
    }

/** An open right-click menu: the cell it's for and where it opened. */
interface MenuAt {
  pos: Pos
  x: number
  y: number
  cell: HTMLElement
}

const samePos = (a: Pos, b: Pos) => a.draft === b.draft && a.row === b.row && a.column === b.column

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
  const [editing, setEditing] = useState<Editing | null>(null)
  const [menu, setMenu] = useState<MenuAt | null>(null)
  const [staged, setStaged] = useState<Staged>(EMPTY_STAGED)
  /** A reload waiting for "Discard unsaved changes?". */
  const [pendingReload, setPendingReload] = useState<(() => void) | null>(null)
  /** The changes in the open Save dialog, frozen when it opened: exactly what's previewed is saved. */
  const [saveChanges, setSaveChanges] = useState<DbChange[] | null>(null)
  const toast = useToast()
  const columnPickerId = useId()
  const gridBox = useRef<HTMLDivElement>(null)
  /** Bumped per full-value request, so a late answer for an older edit is ignored. */
  const fullRequest = useRef(0)
  /** An expanded edit that just ended by clicking away: a click on its own cell doesn't reopen it. */
  const justEnded = useRef<{ pos: Pos; at: number } | null>(null)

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
        fullRequest.current++
        setEditing(null)
        setMenu(null)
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

  /** The grid's cell element, for focus and for anchoring the floating editor. */
  const cellEl = (i: number, column: number) => {
    const el = gridBox.current?.querySelectorAll('tbody tr')[i]?.children[column]
    return el instanceof HTMLElement ? el : null
  }
  const focusCell = (p: Pos) => cellEl(toGrid(p), p.column)?.focus({ preventScroll: true })

  const startEdit = (i: number, column: number, anchor: HTMLElement) => {
    if (!page) return
    const p = fromGrid(i, column)
    if (!canEdit(p)) return
    if (editing && samePos(editing.pos, p)) return
    const recent = justEnded.current
    if (recent && samePos(recent.pos, p) && Date.now() - recent.at < 300) return
    setMenu(null)
    const cell = gridRows[i][column]
    if (editorKind(cell) === 'inline') {
      setEditing({ pos: p, kind: 'inline', start: cell.v })
      return
    }
    if (!cell.truncated) {
      setEditing({ pos: p, kind: 'expanded', anchor, start: cell.v })
      return
    }
    // Only the start of the value is on screen: edit the whole of it. canEdit means the row
    // has a usable key (drafts are never cut off).
    const key = rowKey(page, p.row)
    if (!key) return
    const id = ++fullRequest.current
    setEditing({ pos: p, kind: 'expanded', anchor, start: undefined })
    api
      .dbCell(database.id, table, key, page.columns[column].name)
      .then((v) => {
        if (fullRequest.current !== id) return
        setEditing((e) => (e && samePos(e.pos, p) ? { ...e, start: v } : e))
      })
      .catch((err) => {
        if (fullRequest.current !== id) return
        toast.error(errorMessage(err))
        setEditing((e) => (e && samePos(e.pos, p) ? null : e))
      })
  }

  const endEdit = (p: Pos, start: string | null, end: EditEnd, kind: Editing['kind']) => {
    if (end.how === 'null') applyValue(p, null)
    else if (end.how !== 'cancel' && shouldStage({ ...end, start })) applyValue(p, end.text)
    setEditing(null)
    if (kind === 'expanded' && !end.refocus) justEnded.current = { pos: p, at: Date.now() }
    if (end.move && page) {
      const next = nextEditableColumn(p.column, end.move, page.columns.length, (j) =>
        canEdit({ ...p, column: j })
      )
      const el = next === null ? null : cellEl(toGrid(p), next)
      if (next !== null && el) {
        el.focus({ preventScroll: true })
        startEdit(toGrid(p), next, el)
        return
      }
      focusCell(p)
    } else if (end.refocus) focusCell(p)
  }

  /** Drafts are about to be added or removed: positions in drafts would point at other rows. */
  const dropDraftPositions = () => {
    setEditing((e) => (e?.pos.draft ? null : e))
    setMenu(null)
  }

  const discardAll = () => {
    dropDraftPositions()
    setEditing(null)
    setStaged(EMPTY_STAGED)
  }

  /** What the row item in a cell's menu does; null when the row can't be deleted here. */
  const rowActionFor = (p: Pos): RowAction | null =>
    !page || !editable
      ? null
      : p.draft
        ? 'remove'
        : !canEditRow(page, p.row)
          ? null
          : isDeleted(p)
            ? 'keep'
            : 'delete'

  const runRowAction = (p: Pos) => {
    if (!page) return
    if (p.draft) {
      dropDraftPositions()
      setStaged((s) => removeInsert(s, p.row))
      return
    }
    if (!isDeleted(p)) setEditing((e) => (e && !e.pos.draft && e.pos.row === p.row ? null : e))
    setStaged((s) => toggleDelete(s, page, p.row))
  }

  /** Copies a cell's whole value, loading it first when the grid only has the start. */
  const copyValue = async (p: Pos) => {
    if (!page) return
    const cell = gridRows[toGrid(p)][p.column]
    if (cell.v === null) return
    try {
      let text = cell.v
      if (cell.truncated) {
        const key = p.draft ? null : rowKey(page, p.row)
        if (!key) {
          await navigator.clipboard.writeText(text)
          toast.info('Copied the part shown. This row has no key to load the rest with.')
          return
        }
        text = (await api.dbCell(database.id, table, key, page.columns[p.column].name)) ?? ''
      }
      await navigator.clipboard.writeText(text)
      toast.success('Copied value')
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const closeMenu = useCallback((refocus: boolean) => {
    setMenu((m) => {
      if (m && refocus) m.cell.focus({ preventScroll: true })
      return null
    })
  }, [])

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
      <div className="flex items-center gap-1.5">
        <label htmlFor={columnPickerId} className="text-[13px] text-muted">
          in:
        </label>
        <Select
          id={columnPickerId}
          mono
          className="max-w-[200px]"
          value={searchColumn}
          onChange={setSearchColumn}
          options={[
            { value: '', label: 'All columns' },
            ...(page?.columns ?? [])
              .filter((c) => !c.binary)
              .map((c) => ({ value: c.name, label: c.name }))
          ]}
        />
      </div>
      <Select
        aria-label="Rows per page"
        value={String(query.limit)}
        onChange={(v) => {
          const limit = Number(v) as DbRowsQuery['limit']
          requestQuery({ ...query, offset: 0, limit })
        }}
        options={PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} / page` }))}
      />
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
    setEditing(null)
    setAttempt((a) => a + 1)
  }

  const first = page.offset + 1
  const last = page.offset + page.rows.length
  const empty = page.total === 0 && page.rows.length === 0 && staged.inserts.length === 0
  const tooMany = changes > MAX_CHANGES

  const menuEntries = (m: MenuAt): ContextMenuEntry[] => {
    const p = m.pos
    const column = page.columns[p.column]
    const cell = gridRows[toGrid(p)]?.[p.column]
    if (!cell) return []
    // Focus goes back to the cell after the menu's actions (Edit focuses its editor instead).
    const after = (run: () => void) => () => {
      run()
      focusCell(p)
    }
    const entry = (item: CellMenuItem): ContextMenuEntry => {
      switch (item) {
        case 'divider':
          return 'divider'
        case 'edit':
          return {
            label: 'Edit',
            icon: <PencilIcon />,
            onSelect: () => startEdit(toGrid(p), p.column, m.cell)
          }
        case 'null':
          return { label: 'Set to NULL', onSelect: after(() => applyValue(p, null)) }
        case 'copy':
          return { label: 'Copy value', icon: <CopyIcon />, onSelect: after(() => copyValue(p)) }
        case 'delete':
          return {
            label: 'Delete row',
            icon: <TrashIcon />,
            danger: true,
            disabled: loading,
            onSelect: after(() => runRowAction(p))
          }
        case 'keep':
          return {
            label: 'Keep row',
            icon: <RestartIcon />,
            disabled: loading,
            onSelect: after(() => runRowAction(p))
          }
        case 'remove':
          return {
            label: 'Remove new row',
            icon: <CloseIcon />,
            danger: true,
            disabled: loading,
            onSelect: () => runRowAction(p)
          }
      }
    }
    return cellMenuItems({
      editable: canEdit(p),
      nullable: column.nullable,
      binary: column.binary,
      isNull: cell.v === null,
      rowAction: rowActionFor(p)
    }).map(entry)
  }
  const openMenu = (i: number, column: number, at: { x: number; y: number }, cell: HTMLElement) => {
    const m = { pos: fromGrid(i, column), x: at.x, y: at.y, cell }
    if (menuEntries(m).length > 0) setMenu(m)
  }
  const editPos = editing?.pos
  const expanded = editing?.kind === 'expanded' ? editing : null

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
              ref={gridBox}
              className={`transition-opacity ${loading ? 'opacity-60' : ''}`}
              onKeyDown={(e) => {
                // Escape while a cut-off value is still loading cancels opening its editor.
                if (
                  e.key !== 'Escape' ||
                  editing?.kind !== 'expanded' ||
                  editing.start !== undefined
                )
                  return
                e.preventDefault()
                fullRequest.current++
                setEditing(null)
              }}
            >
              <DataGrid
                columns={page.columns}
                rows={gridRows}
                sort={query.sort}
                onSort={sortBy}
                onEditStart={startEdit}
                canEditCell={(i, j) => canEdit(fromGrid(i, j))}
                onCellMenu={openMenu}
                editing={
                  editing &&
                  editPos && {
                    row: toGrid(editPos),
                    column: editPos.column,
                    node:
                      editing.kind === 'inline' ? (
                        <InlineEditor
                          column={page.columns[editPos.column].name}
                          start={editing.start}
                          onEnd={(end) => endEdit(editPos, editing.start, end, 'inline')}
                        />
                      ) : editing.start === undefined ? (
                        <span className="absolute inset-0 z-[1] flex items-center bg-sidebar px-3 text-faint shadow-[inset_0_0_0_2px_var(--color-accent)]">
                          Loading…
                        </span>
                      ) : null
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
              />
            </div>
            {expanded && expanded.start !== undefined && (
              <ExpandedEditor
                anchor={expanded.anchor}
                column={page.columns[expanded.pos.column].name}
                nullable={page.columns[expanded.pos.column].nullable}
                start={expanded.start}
                onEnd={(end) => endEdit(expanded.pos, expanded.start ?? null, end, 'expanded')}
              />
            )}
            {menu && (
              <ContextMenu
                x={menu.x}
                y={menu.y}
                label={`${page.columns[menu.pos.column].name} cell`}
                items={menuEntries(menu)}
                onClose={closeMenu}
              />
            )}
            <div className="flex items-center justify-between gap-3 pt-2">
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

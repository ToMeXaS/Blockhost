import { useEffect, useState } from 'react'
import type { DatabaseInfo, DbRowsPage, DbRowsQuery } from '../../../../shared/types'
import { api, errorMessage } from '../../lib/api'
import { rowKey } from '../../lib/stagedChanges'
import { SearchIcon } from '../icons'
import { Button, ErrorText, inputClass, Notice } from '../ui'
import { CellPanel } from './CellPanel'
import { DataGrid } from './DataGrid'

const PAGE_SIZES: DbRowsQuery['limit'][] = [25, 50, 100, 250]
/** Remembered for the session, across tables. */
let lastLimit: DbRowsQuery['limit'] = 50

const SEARCH_DEBOUNCE_MS = 300
const SEARCH_MAX = 200
const count = (n: number) => n.toLocaleString('en-US')
const selectClass =
  'h-9 rounded-btn border border-border-strong bg-sidebar px-2 text-sm text-text outline-none transition-colors focus:border-accent'

/** One table's rows: sort, search, page size and paging. Read-only for now. */
export function DataTab({
  database,
  table,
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
  const [selected, setSelected] = useState<{ row: number; column: number } | null>(null)

  useEffect(() => onDirtyChange(0), [onDirtyChange])

  useEffect(() => {
    // Whitespace-only counts as no search; otherwise the term is sent as typed.
    const term = searchText.trim() ? searchText : ''
    const timer = setTimeout(() => {
      setQuery((q) => {
        const search = term ? { term, column: searchColumn || undefined } : undefined
        if (q.search?.term === search?.term && q.search?.column === search?.column) return q
        return { ...q, offset: 0, search }
      })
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
        // Positions refer to the old rows.
        setSelected(null)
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

  const sortBy = (column: string) =>
    setQuery((q) => {
      const dir = q.sort?.column === column ? q.sort.dir : undefined
      const sort =
        dir === undefined
          ? { column, dir: 'asc' as const }
          : dir === 'asc'
            ? { column, dir: 'desc' as const }
            : undefined
      return { ...q, offset: 0, sort }
    })

  const errorBlock = error && (
    <div className="space-y-2">
      <ErrorText>{error}</ErrorText>
      <Button size="sm" disabled={loading} onClick={() => setAttempt((a) => a + 1)}>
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
          lastLimit = limit
          setQuery((q) => ({ ...q, offset: 0, limit }))
        }}
      >
        {PAGE_SIZES.map((n) => (
          <option key={n} value={n}>
            {n} / page
          </option>
        ))}
      </select>
    </div>
  )

  if (!page) {
    return (
      <div className="space-y-3">
        {toolbar}
        {errorBlock || <p className="text-sm text-faint">Loading…</p>}
      </div>
    )
  }

  const first = page.offset + 1
  const last = page.offset + page.rows.length
  const empty = page.total === 0 && page.rows.length === 0
  const sel = selected && page.rows[selected.row] ? selected : null
  const selKey = sel && rowKey(page, sel.row)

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
      {empty && !error ? (
        <p className="text-sm text-faint">
          {query.search ? 'No rows match.' : 'This table is empty.'}
        </p>
      ) : (
        !empty && (
          <>
            <div className="flex items-start gap-4">
              <div className={`min-w-0 flex-1 transition-opacity ${loading ? 'opacity-60' : ''}`}>
                <DataGrid
                  columns={page.columns}
                  rows={page.rows}
                  sort={query.sort}
                  onSort={sortBy}
                  selected={sel}
                  onSelect={(row, column) => setSelected({ row, column })}
                />
              </div>
              {sel && (
                <CellPanel
                  key={`${sel.row}:${sel.column}`}
                  column={page.columns[sel.column]}
                  cell={page.rows[sel.row][sel.column]}
                  loadFull={
                    selKey
                      ? () => api.dbCell(database.id, table, selKey, page.columns[sel.column].name)
                      : null
                  }
                  editable={false}
                  onClose={() => setSelected(null)}
                />
              )}
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] text-muted">
                {page.rows.length > 0
                  ? `Rows ${count(first)}–${count(last)} of ${count(page.total)}`
                  : 'No rows'}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={loading || query.offset === 0}
                  onClick={() =>
                    setQuery((q) => ({ ...q, offset: Math.max(0, q.offset - q.limit) }))
                  }
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  disabled={loading || query.offset + query.limit >= page.total}
                  onClick={() => setQuery((q) => ({ ...q, offset: q.offset + q.limit }))}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )
      )}
    </div>
  )
}

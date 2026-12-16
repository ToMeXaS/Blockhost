import { useEffect, useState } from 'react'
import type { DatabaseInfo, DbRowsPage, DbTableInfo } from '../../../shared/types'
import { api, errorMessage } from '../lib/api'
import { formatBytes } from '../lib/format'
import { ArrowLeftIcon } from './icons'
import { Button, Card, ErrorText, Table, Td, Th, trClass } from './ui'

const PAGE_SIZE = 50
const count = (n: number) => n.toLocaleString('en-US')

function RowsViewer({ database, table }: { database: DatabaseInfo; table: string }) {
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [page, setPage] = useState<DbRowsPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError(null)
    api
      .dbRows(database.id, table, { offset, limit: PAGE_SIZE })
      .then((p) => {
        if (!alive) return
        // Rows were deleted since the last page: jump to the last page that still exists.
        const lastPage = Math.floor((p.total - 1) / PAGE_SIZE) * PAGE_SIZE
        if (p.rows.length === 0 && p.total > 0 && offset > lastPage) {
          setOffset(lastPage)
          return
        }
        setPage(p)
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
  }, [database.id, table, offset, attempt])

  const errorBlock = error && (
    <div className="space-y-2">
      <ErrorText>{error}</ErrorText>
      <Button size="sm" disabled={loading} onClick={() => setAttempt((a) => a + 1)}>
        Try again
      </Button>
    </div>
  )

  if (!page) return errorBlock || <p className="text-sm text-faint">Loading…</p>
  if (page.total === 0 && page.rows.length === 0 && !error) {
    return <p className="text-sm text-faint">This table is empty.</p>
  }

  const first = page.offset + 1
  const last = page.offset + page.rows.length

  return (
    <div className="space-y-3">
      {errorBlock}
      <Table>
        <thead>
          <tr>
            {page.columns.map((c) => (
              <Th key={c.name} plain>
                {c.name}
              </Th>
            ))}
          </tr>
        </thead>
        <tbody>
          {page.rows.map((row, i) => (
            <tr key={page.offset + i} className={trClass}>
              {row.map((cell, j) => (
                <Td
                  key={j}
                  title={cell.v ?? 'NULL'}
                  className="max-w-[320px] truncate font-mono text-[13px] whitespace-nowrap"
                >
                  {cell.v === null ? <span className="text-faint italic">NULL</span> : cell.v}
                </Td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] text-muted">
          {page.rows.length > 0
            ? `Rows ${count(first)}–${count(last)} of ${count(page.total)}`
            : 'No rows'}
        </span>
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={loading || offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </Button>
          <Button
            size="sm"
            disabled={loading || offset + PAGE_SIZE >= page.total}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  )
}

/** Read-only browser for one database: its tables, then a table's rows. */
export function DbTablesView({ database, onBack }: { database: DatabaseInfo; onBack: () => void }) {
  const [tables, setTables] = useState<DbTableInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api
      .dbTables(database.id)
      .then((t) => {
        if (alive) setTables(t)
      })
      .catch((err) => {
        if (alive) setError(errorMessage(err))
      })
    return () => {
      alive = false
    }
  }, [database.id])

  return (
    <div className="space-y-4 pb-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm text-text-2 transition-colors hover:text-text"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        Databases
      </button>

      {selected === null ? (
        <Card
          title={<span className="font-mono">{database.name}</span>}
          description="Tables in this database. Read-only."
        >
          {error ? (
            <ErrorText>{error}</ErrorText>
          ) : tables === null ? (
            <p className="text-sm text-faint">Loading…</p>
          ) : tables.length === 0 ? (
            <p className="text-sm text-faint">
              No tables yet. Plugins create them the first time they connect.
            </p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Name</Th>
                  <Th className="text-right">Rows</Th>
                  <Th className="text-right">Size</Th>
                </tr>
              </thead>
              <tbody>
                {tables.map((t) => (
                  <tr
                    key={t.name}
                    role="button"
                    tabIndex={0}
                    aria-label={`Open table ${t.name}`}
                    className={`${trClass} cursor-pointer outline-none focus-visible:bg-panel-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent`}
                    onClick={() => setSelected(t.name)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setSelected(t.name)
                      }
                    }}
                  >
                    <Td className="font-mono text-text">{t.name}</Td>
                    <Td className="text-right font-mono" title="Approximate count">
                      ~{count(t.rows)}
                    </Td>
                    <Td className="text-right font-mono">{formatBytes(t.bytes)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : (
        <Card
          title={
            <span className="font-mono">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-muted transition-colors hover:text-text"
              >
                {database.name}
              </button>
              <span className="px-1.5 text-faint">/</span>
              {selected}
            </span>
          }
        >
          <RowsViewer key={selected} database={database} table={selected} />
        </Card>
      )}
    </div>
  )
}

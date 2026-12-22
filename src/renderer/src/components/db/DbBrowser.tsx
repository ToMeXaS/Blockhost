import { useEffect, useState } from 'react'
import type { DatabaseInfo, DbTableInfo } from '../../../../shared/types'
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges'
import { api, errorMessage } from '../../lib/api'
import { formatBytes, formatCount } from '../../lib/format'
import { ConfirmDialog } from '../ConfirmDialog'
import { ArrowLeftIcon, RestartIcon } from '../icons'
import { ErrorText, inputClass, Segmented } from '../ui'
import { DataTab } from './DataTab'
import { SqlTab } from './SqlTab'
import { StructureTab } from './StructureTab'

type Tab = 'data' | 'structure'
/** What the content area shows: a table (on one of its tabs) or the database-wide SQL console. */
type View = { kind: 'table'; table: string; tab: Tab } | { kind: 'sql' } | null

const TABS: { value: Tab; label: string }[] = [
  { value: 'data', label: 'Data' },
  { value: 'structure', label: 'Structure' }
]

const itemClass = (active: boolean) =>
  `block w-full rounded-btn px-2.5 py-1.5 text-left transition-colors ${
    active ? 'bg-nav-active text-text' : 'text-text-2 hover:bg-panel-2 hover:text-text'
  }`

/** One database: its tables in a sidebar, and a table's data (or the SQL console) beside it. */
export function DbBrowser({
  database,
  serverRunning,
  onBack
}: {
  database: DatabaseInfo
  serverRunning: boolean
  onBack: () => void
}) {
  const [tables, setTables] = useState<DbTableInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadCount, setLoadCount] = useState(0)
  const [filter, setFilter] = useState('')
  const [view, setView] = useState<View>(null)
  const [dirty, setDirty] = useState(0)
  useUnsavedChanges(dirty)
  /** An action waiting for "Discard unsaved changes?" to be confirmed. */
  const [pending, setPending] = useState<(() => void) | null>(null)

  useEffect(() => {
    let alive = true
    setError(null)
    api
      .dbTables(database.id)
      .then((t) => {
        if (!alive) return
        setTables(t)
        // Open the first table straight away, on the first load only.
        setView((v) => v ?? (t.length > 0 ? { kind: 'table', table: t[0].name, tab: 'data' } : v))
      })
      .catch((err) => {
        if (alive) setError(errorMessage(err))
      })
    return () => {
      alive = false
    }
  }, [database.id, loadCount])

  /** Runs `action` now, or after the user agrees to drop their unsaved changes. */
  const guard = (action: () => void) => {
    if (dirty > 0) setPending(() => action)
    else action()
  }

  const go = (next: View) =>
    guard(() => {
      setDirty(0)
      setView(next)
    })

  const needle = filter.trim().toLowerCase()
  const shown = tables?.filter((t) => t.name.toLowerCase().includes(needle)) ?? []
  const current = view?.kind === 'table' ? view.table : null

  return (
    <div className="space-y-4 pb-6">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm">
        <button
          type="button"
          onClick={() => guard(onBack)}
          className="inline-flex items-center gap-2 text-muted transition-colors hover:text-text"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          Databases
        </button>
        <span aria-hidden="true" className="text-faint">
          /
        </span>
        <span aria-current="page" className="font-mono font-medium text-text">
          {database.name}
        </span>
      </nav>

      <div className="flex items-start gap-4">
        <aside className="w-60 shrink-0 space-y-2 rounded-card bg-panel p-3">
          <div className="flex items-center gap-2">
            <input
              className={`${inputClass} h-8 py-1 text-[13px]`}
              placeholder="Filter tables…"
              aria-label="Filter tables"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            {/* Styled like the filter input next to it, so the pair reads as one control row. */}
            <button
              type="button"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-btn border border-border-strong bg-sidebar text-text-2 outline-none transition-colors hover:border-accent hover:text-text focus-visible:border-accent"
              aria-label="Refresh tables"
              title="Refresh tables"
              onClick={() => setLoadCount((n) => n + 1)}
            >
              <RestartIcon className="h-4 w-4 shrink-0" />
            </button>
          </div>

          {error ? (
            <ErrorText>{error}</ErrorText>
          ) : tables === null ? (
            <p className="px-1 text-sm text-faint">Loading…</p>
          ) : tables.length === 0 ? (
            <p className="px-1 text-sm text-faint">
              No tables yet. Plugins create them the first time they connect.
            </p>
          ) : shown.length === 0 ? (
            <p className="px-1 text-sm text-faint">No tables match.</p>
          ) : (
            <nav
              aria-label="Tables"
              className="max-h-[calc(100vh-300px)] space-y-0.5 overflow-y-auto"
            >
              {shown.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  aria-current={current === t.name ? 'true' : undefined}
                  onClick={() => {
                    if (current !== t.name) go({ kind: 'table', table: t.name, tab: 'data' })
                  }}
                  className={itemClass(current === t.name)}
                >
                  <span className="block truncate font-mono text-[13px]" title={t.name}>
                    {t.name}
                  </span>
                  <span className="block text-[11px] text-faint">
                    ~{formatCount(t.rows)} rows · {formatBytes(t.bytes)}
                  </span>
                </button>
              ))}
            </nav>
          )}

          <div className="border-t border-border-soft pt-2">
            <button
              type="button"
              aria-current={view?.kind === 'sql' ? 'true' : undefined}
              onClick={() => {
                if (view?.kind !== 'sql') go({ kind: 'sql' })
              }}
              className={itemClass(view?.kind === 'sql')}
            >
              <span className="font-mono text-[13px]">
                <span className="text-accent">&gt;_</span> SQL console
              </span>
            </button>
          </div>
        </aside>

        <section className="min-w-0 flex-1 rounded-card bg-panel p-6">
          {view === null ? (
            <p className="text-sm text-faint">Pick a table on the left.</p>
          ) : view.kind === 'sql' ? (
            <div className="space-y-4">
              <h2 className="text-[15px] font-semibold text-text">SQL console</h2>
              <SqlTab
                key={database.id}
                database={database}
                serverRunning={serverRunning}
                onWrote={() => setLoadCount((n) => n + 1)}
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="min-w-0 truncate font-mono text-[15px] font-semibold text-text">
                  {view.table}
                </h2>
                <Segmented
                  label="Table view"
                  options={TABS}
                  value={view.tab}
                  onChange={(tab) => {
                    if (tab !== view.tab) go({ ...view, tab })
                  }}
                />
              </div>
              {view.tab === 'data' ? (
                <DataTab
                  key={view.table}
                  database={database}
                  table={view.table}
                  serverRunning={serverRunning}
                  onDirtyChange={setDirty}
                />
              ) : (
                <StructureTab key={view.table} database={database} table={view.table} />
              )}
            </div>
          )}
        </section>
      </div>

      {pending && (
        <ConfirmDialog
          title={`Discard ${dirty} unsaved ${dirty === 1 ? 'change' : 'changes'}?`}
          body="Your edits to this table haven't been saved."
          confirmLabel="Discard"
          danger
          onConfirm={() => {
            const action = pending
            setPending(null)
            action()
          }}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  )
}

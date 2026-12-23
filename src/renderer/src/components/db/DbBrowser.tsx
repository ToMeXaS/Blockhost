import { useEffect, useState } from 'react'
import type { DatabaseInfo, DbTableInfo } from '../../../../shared/types'
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges'
import { api, errorMessage } from '../../lib/api'
import { formatBytes, formatCount } from '../../lib/format'
import { ConfirmDialog } from '../ConfirmDialog'
import { ArrowLeftIcon, RestartIcon } from '../icons'
import { ErrorText, iconButtonClass, inputClass, Segmented } from '../ui'
import { DataTab } from './DataTab'
import { SqlTab } from './SqlTab'
import { StructureTab } from './StructureTab'

type Tab = 'data' | 'structure'
/** What the content area shows: a table (on one of its tabs) or the page to run SQL on. */
type View = { kind: 'table'; table: string; tab: Tab } | { kind: 'sql' } | null

const TABS: { value: Tab; label: string }[] = [
  { value: 'data', label: 'Rows' },
  { value: 'structure', label: 'Columns' }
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
    <div className="space-y-3 pb-2">
      <div>
        <button
          type="button"
          onClick={() => guard(onBack)}
          className="inline-flex items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-text"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          All databases
        </button>
        <h2 className="mt-1 truncate font-mono text-lg font-medium leading-6">{database.name}</h2>
      </div>

      <div className="flex items-start gap-3">
        <aside className="w-52 shrink-0 space-y-2">
          <div className="flex items-center gap-2">
            <input
              className={inputClass}
              placeholder="Find a table"
              aria-label="Find a table"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <button
              type="button"
              className={iconButtonClass}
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
            <p className="px-1 text-muted">Loading…</p>
          ) : tables.length === 0 ? (
            <p className="px-1 text-muted">
              No tables yet. Plugins create them the first time they connect.
            </p>
          ) : shown.length === 0 ? (
            <p className="px-1 text-muted">No table matches.</p>
          ) : (
            <nav
              aria-label="Tables"
              className="max-h-[max(180px,calc(100vh-320px))] space-y-0.5 overflow-y-auto"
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
                  <span className="block text-xs text-muted">
                    about {formatCount(t.rows)} {t.rows === 1 ? 'row' : 'rows'},{' '}
                    {formatBytes(t.bytes)}
                  </span>
                </button>
              ))}
            </nav>
          )}

          <div className="border-t border-border pt-2">
            <button
              type="button"
              aria-current={view?.kind === 'sql' ? 'true' : undefined}
              onClick={() => {
                if (view?.kind !== 'sql') go({ kind: 'sql' })
              }}
              className={itemClass(view?.kind === 'sql')}
            >
              Run SQL
            </button>
          </div>
        </aside>

        <section className="min-w-0 flex-1 rounded-card bg-panel px-4 py-3.5">
          {view === null ? (
            <p className="text-muted">
              {tables?.length === 0
                ? 'Tables show up here once a plugin has saved something.'
                : 'Pick a table on the left.'}
            </p>
          ) : view.kind === 'sql' ? (
            <div className="space-y-4">
              <h3 className="font-semibold">Run SQL</h3>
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
                <h3 className="min-w-0 truncate font-mono text-sm font-semibold">{view.table}</h3>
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

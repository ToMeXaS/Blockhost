import { useEffect, useRef, useState } from 'react'
import { classifySql } from '../../../../shared/dbChanges'
import type { DatabaseInfo, DbQueryResult } from '../../../../shared/types'
import { api, errorMessage } from '../../lib/api'
import { formatCount } from '../../lib/format'
import { addToHistory } from '../../lib/sqlHistory'
import { ConfirmDialog } from '../ConfirmDialog'
import { Button, ErrorText, inputClass, Notice } from '../ui'
import { DataGrid } from './DataGrid'
import { RUNNING_WARNING } from './copy'

/** This session's statements per database id, newest first. */
const history = new Map<string, string[]>()

/** Same cap as the main side's `db:query` validation. */
const SQL_MAX = 100_000

type Outcome = DbQueryResult | { kind: 'error'; message: string }

const rowsLabel = (n: number) => `${formatCount(n)} ${n === 1 ? 'row' : 'rows'}`

/** A database-wide console: one statement per run, writes confirmed first. */
export function SqlTab({
  database,
  serverRunning,
  onWrote
}: {
  database: DatabaseInfo
  serverRunning: boolean
  onWrote: () => void
}) {
  const [sql, setSql] = useState('')
  const [running, setRunning] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  /** A write statement waiting for "This will change the database. Run it?". */
  const [confirming, setConfirming] = useState<string | null>(null)
  const [recent, setRecent] = useState(() => history.get(database.id) ?? [])
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const execute = async (statement: string) => {
    const next = addToHistory(history.get(database.id) ?? [], statement)
    history.set(database.id, next)
    setRecent(next)
    setRunning(true)
    try {
      const result = await api.dbQuery(database.id, statement)
      if (!alive.current) return
      setOutcome(result)
      if (result.kind === 'ok' || classifySql(statement) === 'write') onWrote()
    } catch (err) {
      if (alive.current) setOutcome({ kind: 'error', message: errorMessage(err) })
    } finally {
      if (alive.current) setRunning(false)
    }
  }

  const run = () => {
    const statement = sql.trim()
    if (!statement || running || confirming !== null) return
    if (classifySql(statement) === 'write') setConfirming(statement)
    else void execute(statement)
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <textarea
          className={`${inputClass} min-h-[140px] font-mono text-[13px]`}
          aria-label="SQL statement"
          spellCheck={false}
          maxLength={SQL_MAX}
          placeholder="SELECT * FROM luckperms_players LIMIT 10"
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              run()
            }
          }}
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] text-muted">One statement at a time. Ctrl+Enter runs it.</p>
          <Button variant="primary" disabled={running || !sql.trim()} onClick={run}>
            {running ? 'Running…' : 'Run'}
          </Button>
        </div>
      </div>

      {outcome?.kind === 'error' && <ErrorText>{outcome.message}</ErrorText>}
      {outcome?.kind === 'ok' && (
        <Notice tone="ok">
          Done. {rowsLabel(outcome.affected)} changed
          {outcome.insertId > 0 ? `, the first new id is ${outcome.insertId}` : ''}.
        </Notice>
      )}
      {outcome?.kind === 'rows' &&
        (outcome.rows.length === 0 ? (
          <p className="text-muted">No rows.</p>
        ) : (
          <div className="space-y-2">
            <p className="text-[13px] text-muted">
              {rowsLabel(outcome.rows.length)}
              {outcome.truncated && ', showing the first 1,000.'}
            </p>
            <DataGrid columns={outcome.columns.map((name) => ({ name }))} rows={outcome.rows} />
          </div>
        ))}

      {recent.length > 0 && (
        <section className="space-y-1.5 border-t border-border pt-3">
          <h3 className="text-[13px] font-semibold text-text">Run before</h3>
          <ul className="space-y-0.5">
            {recent.map((entry) => (
              <li key={entry}>
                <button
                  type="button"
                  title={entry}
                  onClick={() => setSql(entry)}
                  className="block w-full truncate text-left font-mono text-[12px] text-text-2 hover:text-text"
                >
                  {entry}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {confirming !== null && (
        <ConfirmDialog
          title="This will change the database. Run it?"
          body={
            <div className="space-y-3">
              <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-btn bg-inset px-3 py-2 font-mono text-[12px] text-text">
                {confirming}
              </pre>
              {serverRunning && <Notice tone="warn">{RUNNING_WARNING}</Notice>}
            </div>
          }
          confirmLabel="Run"
          danger
          onConfirm={() => {
            const statement = confirming
            setConfirming(null)
            void execute(statement)
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </div>
  )
}

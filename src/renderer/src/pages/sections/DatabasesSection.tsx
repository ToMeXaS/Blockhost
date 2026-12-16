import { useCallback, useEffect, useState } from 'react'
import type { DatabaseInfo, DbEngineStatus, ServerView } from '../../../../shared/types'
import { DatabaseCard } from '../../components/DatabaseCard'
import { DbBrowser } from '../../components/db/DbBrowser'
import { Button, Card, ErrorText, Field, inputClass, Notice } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'

/** Same rule the main process applies to the name the user picks. */
const NAME_RE = /^[A-Za-z0-9 _-]{1,24}$/

function SetupProgress({ status }: { status: DbEngineStatus }) {
  const percent = status.progress ?? 0
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-[13px]">
        <span className="text-text-2">Setting up MariaDB…</span>
        <span className="font-mono text-muted">{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-label="Setting up MariaDB"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 overflow-hidden rounded-full bg-panel-2"
      >
        <span
          className="block h-full rounded-full bg-accent transition-[width]"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-xs text-faint">This is a one-time download.</p>
    </div>
  )
}

function CreateForm({
  serverId,
  initialName,
  onCreated,
  onCancel
}: {
  serverId: string
  initialName: string
  onCreated: () => void
  onCancel: () => void
}) {
  const [name, setName] = useState(initialName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const valid = NAME_RE.test(name)

  async function create() {
    setBusy(true)
    setError(null)
    try {
      await api.dbCreate(serverId, name)
      onCreated()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid && !busy) void create()
      }}
    >
      <Field
        label="Name"
        hint="Up to 24 letters, numbers, spaces, hyphens or underscores. The server's name is added in front."
      >
        <input
          className={`${inputClass} max-w-[320px] font-mono`}
          value={name}
          autoFocus
          disabled={busy}
          placeholder="luckperms"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      {error && <ErrorText>{error}</ErrorText>}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!valid || busy}>
          {busy ? 'Creating…' : 'Create database'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export function DatabasesSection({
  server,
  status,
  refreshStatus,
  onCountChanged
}: {
  server: ServerView
  /** The engine status, from the page's single `useDbStatus`. */
  status: DbEngineStatus | null
  refreshStatus: () => Promise<void>
  onCountChanged: (count: number) => void
}) {
  const [list, setList] = useState<DatabaseInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [browsing, setBrowsing] = useState<DatabaseInfo | null>(null)
  const [retrying, setRetrying] = useState(false)

  const load = useCallback(async () => {
    try {
      const next = await api.dbList(server.id)
      setList(next)
      setError(null)
      onCountChanged(next.length)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [server.id, onCountChanged])

  useEffect(() => {
    setList(null)
    setCreating(false)
    setBrowsing(null)
    void load()
  }, [load])

  const tryAgain = async () => {
    setRetrying(true)
    try {
      await api.dbRetry()
    } catch {
      // The status below says why.
    }
    await refreshStatus()
    await load()
    setRetrying(false)
  }

  const created = () => {
    setCreating(false)
    void load()
  }

  const items = list ?? []

  if (browsing) {
    return (
      <DbBrowser
        database={browsing}
        serverRunning={server.status !== 'stopped' && server.status !== 'crashed'}
        onBack={() => setBrowsing(null)}
      />
    )
  }

  return (
    <div className="space-y-4 pb-6">
      {status?.state === 'error' && (
        <Notice tone="danger">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="min-w-0 flex-1">
              {status.message ?? 'The database engine stopped working.'}
            </span>
            <Button size="sm" disabled={retrying} onClick={() => void tryAgain()}>
              {retrying ? 'Trying…' : 'Try again'}
            </Button>
          </div>
        </Notice>
      )}
      {status?.state === 'running' && status.message && (
        <Notice tone="warn">{status.message}</Notice>
      )}
      {error && (
        <div className="space-y-2">
          <ErrorText>{error}</ErrorText>
          <Button size="sm" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      )}

      {list === null ? (
        !error && <p className="text-sm text-faint">Loading…</p>
      ) : items.length === 0 ? (
        <Card
          title="Databases"
          description="Plugins like LuckPerms and CoreProtect can keep their data in a database."
        >
          <div className="space-y-4">
            {status?.state === 'installing' && <SetupProgress status={status} />}
            {creating ? (
              <CreateForm
                serverId={server.id}
                initialName="main"
                onCreated={created}
                onCancel={() => setCreating(false)}
              />
            ) : (
              <Button variant="primary" onClick={() => setCreating(true)}>
                Create database
              </Button>
            )}
          </div>
        </Card>
      ) : (
        <>
          {status?.state === 'installing' && (
            <Card>
              <SetupProgress status={status} />
            </Card>
          )}
          {items.map((db) => (
            <DatabaseCard
              key={db.id}
              database={db}
              engine={status}
              onBrowse={() => setBrowsing(db)}
              onDeleted={() => void load()}
            />
          ))}
          {creating ? (
            <Card title="Add another database">
              <CreateForm
                serverId={server.id}
                initialName=""
                onCreated={created}
                onCancel={() => setCreating(false)}
              />
            </Card>
          ) : (
            <Button onClick={() => setCreating(true)}>Add another database</Button>
          )}
        </>
      )}
    </div>
  )
}

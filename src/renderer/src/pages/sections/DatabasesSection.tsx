import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import type { DatabaseInfo, DbEngineStatus, ServerView } from '../../../../shared/types'
import { DatabaseCard } from '../../components/DatabaseCard'
import { DbBrowser } from '../../components/db/DbBrowser'
import { PlusIcon } from '../../components/icons'
import { useToast } from '../../components/Toaster'
import {
  Button,
  Card,
  EmptyState,
  ErrorText,
  Field,
  inputClass,
  Notice,
  PageTitle,
  readableClass
} from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { dropIndex, moveItem } from '../../lib/reorder'

/** Same rule the main process applies to the name the user picks. */
const NAME_RE = /^[A-Za-z0-9 _-]{1,24}$/

function SetupProgress({ status }: { status: DbEngineStatus }) {
  const percent = status.progress ?? 0
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-[13px]">
        <span className="text-text-2">Setting up MariaDB…</span>
        <span className="text-muted">{percent}%</span>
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
          className="block h-full rounded-full bg-mark transition-[width]"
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
  const toast = useToast()
  /** The card whose drag handle is held, so only that card is draggable. */
  const [armed, setArmed] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [drop, setDrop] = useState<{ id: string; side: 'before' | 'after' } | null>(null)
  /** Mirrors `dragging` for the window listeners, which outlive the render that added them. */
  const draggingRef = useRef<string | null>(null)
  /** Set while a new order is being saved, so a failed save can't undo a later move. */
  const reordering = useRef(false)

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

  /** Shows the new order at once, saves it, and puts the old one back if saving fails. */
  async function move(from: number, to: number) {
    if (!list || from === to || reordering.current) return
    const before = list
    const next = moveItem(list, from, to)
    reordering.current = true
    setList(next)
    try {
      await api.dbReorder(
        server.id,
        next.map((d) => d.id)
      )
    } catch (err) {
      setList(before)
      toast.error(errorMessage(err))
    } finally {
      reordering.current = false
    }
  }

  const dragFrom = items.findIndex((d) => d.id === dragging)
  const dropTarget = drop ? items.findIndex((d) => d.id === drop.id) : -1
  /** Where the dragged card would land, or null when either card is gone. */
  const dropTo =
    drop && dragFrom >= 0 && dropTarget >= 0 ? dropIndex(dragFrom, dropTarget, drop.side) : null
  const dropMoves = dropTo !== null && dropTo !== dragFrom

  /** Lets the card be dragged until the pointer is released anywhere, unless a drag began. */
  function arm(id: string) {
    setArmed(id)
    const release = () => {
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      if (draggingRef.current === null) setArmed(null)
    }
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
  }

  function endDrag() {
    draggingRef.current = null
    setArmed(null)
    setDragging(null)
    setDrop(null)
  }

  /** Targets the card nearest the pointer, so drops in the gaps between cards count too. */
  function dragOver(e: DragEvent<HTMLDivElement>) {
    if (dragging === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const cards = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-db-id]')]
    if (cards.length === 0) return
    const above = cards.find((c) => {
      const box = c.getBoundingClientRect()
      return e.clientY < box.top + box.height / 2
    })
    const last = cards[cards.length - 1]
    const next = above
      ? { id: above.dataset.dbId ?? '', side: 'before' as const }
      : { id: last.dataset.dbId ?? '', side: 'after' as const }
    if (drop?.id !== next.id || drop.side !== next.side) setDrop(next)
  }

  function dragLeave(e: DragEvent<HTMLDivElement>) {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null)
  }

  function dropOn(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    if (dropMoves && dropTo !== null) void move(dragFrom, dropTo)
    endDrag()
  }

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
    <div className={`${readableClass} space-y-4 pb-6`}>
      <PageTitle
        title="Databases"
        description="Plugins like LuckPerms and CoreProtect can keep their data in a database."
        actions={
          items.length > 0 && !creating ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <PlusIcon className="h-4 w-4" />
              New database
            </Button>
          ) : undefined
        }
      />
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
        <Card title={creating ? 'New database' : undefined}>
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
              <EmptyState
                action={
                  <Button variant="primary" onClick={() => setCreating(true)}>
                    Create database
                  </Button>
                }
              >
                No databases yet. Create one when a plugin asks for MySQL or MariaDB.
              </EmptyState>
            )}
          </div>
        </Card>
      ) : (
        <>
          {creating && (
            <Card title="New database">
              <CreateForm
                serverId={server.id}
                initialName=""
                onCreated={created}
                onCancel={() => setCreating(false)}
              />
            </Card>
          )}
          {status?.state === 'installing' && (
            <Card>
              <SetupProgress status={status} />
            </Card>
          )}
          <div
            className="divide-y divide-border-soft border-y border-border-soft"
            onDragOver={dragOver}
            onDragLeave={dragLeave}
            onDrop={dropOn}
          >
            {items.map((db, i) => (
              <div
                key={db.id}
                data-db-id={db.id}
                className={`relative ${dragging === db.id ? 'opacity-50' : ''}`}
                draggable={armed === db.id}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', db.name)
                  draggingRef.current = db.id
                  setDragging(db.id)
                }}
                onDragEnd={endDrag}
              >
                {dropMoves && drop?.id === db.id && (
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-mark ${
                      drop.side === 'before' ? '-top-px' : '-bottom-px'
                    }`}
                  />
                )}
                <DatabaseCard
                  database={db}
                  engine={status}
                  onBrowse={() => setBrowsing(db)}
                  onDeleted={() => void load()}
                  reorder={
                    items.length > 1
                      ? {
                          onMoveUp: i > 0 ? () => void move(i, i - 1) : undefined,
                          onMoveDown: i < items.length - 1 ? () => void move(i, i + 1) : undefined,
                          onHandlePress: () => arm(db.id)
                        }
                      : undefined
                  }
                />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

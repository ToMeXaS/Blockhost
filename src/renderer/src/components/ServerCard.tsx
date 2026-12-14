import { useState, type FormEvent, type ReactNode } from 'react'
import { SERVER_TYPE_LABELS, type ServerView } from '../../../shared/types'
import { useCopy } from '../hooks/useCopy'
import { api, errorMessage } from '../lib/api'
import { withProperty } from '../lib/dashboard'
import { formatRam, javaLabel, serverAddress } from '../lib/format'
import { CopyIcon, Logo, PencilIcon } from './icons'
import { useToast } from './Toaster'
import { Button, inputClass, StatusPill } from './ui'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 text-sm">
      <span className="text-muted">{label}</span>
      <span className="flex min-w-0 items-center gap-2 text-text">{children}</span>
    </div>
  )
}

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-8 w-8 items-center justify-center rounded-btn bg-panel-2 text-text-2 transition-colors hover:text-text"
    >
      <PencilIcon className="h-4 w-4" />
    </button>
  )
}

function InlineEdit({
  initial,
  label,
  inputMode,
  onSave,
  onCancel
}: {
  initial: string
  label: string
  inputMode?: 'numeric'
  onSave: (value: string) => Promise<boolean>
  onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const [saving, setSaving] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    const ok = await onSave(value.trim())
    setSaving(false)
    if (ok) onCancel()
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex items-center gap-2">
      <input
        autoFocus
        aria-label={label}
        inputMode={inputMode}
        className={`${inputClass} h-8 w-full min-w-0 max-w-40 py-0`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !saving) onCancel()
        }}
      />
      <Button type="submit" size="sm" variant="primary" disabled={saving || !value.trim()}>
        Save
      </Button>
    </form>
  )
}

export function ServerCard({
  server,
  online,
  maxPlayers,
  onChanged,
  onMaxPlayersChanged
}: {
  server: ServerView
  online: number
  maxPlayers: number | null
  onChanged: () => void
  onMaxPlayersChanged: () => void
}) {
  const toast = useToast()
  const top = useCopy()
  const row = useCopy()
  const [editing, setEditing] = useState<'name' | 'players' | null>(null)
  const address = serverAddress(server)
  const running = server.status === 'running'

  async function rename(name: string): Promise<boolean> {
    try {
      await api.updateServer(server.id, { name })
      onChanged()
      return true
    } catch (err) {
      toast.error(errorMessage(err))
      return false
    }
  }

  async function setMaxPlayers(raw: string): Promise<boolean> {
    const n = Number(raw)
    const digits = /^\d+$/.test(raw)
    if (!digits || !Number.isInteger(n) || n < 1 || n > 10_000) {
      toast.error('Max players must be a whole number from 1 to 10000.')
      return false
    }
    try {
      const entries = await api.readProperties(server.id)
      await api.writeProperties(server.id, withProperty(entries, 'max-players', String(n)))
      onMaxPlayersChanged()
      if (running) toast.success('Saved. The new limit applies after a restart.')
      return true
    } catch (err) {
      toast.error(errorMessage(err))
      return false
    }
  }

  return (
    <section className="rounded-card bg-panel p-5">
      <h2 className="mb-4 text-[15px] font-semibold text-text">Server</h2>
      <div className="mb-3 flex items-center justify-between gap-3 rounded-card bg-panel-2 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-btn bg-[#2f5d2c]">
            <Logo className="h-6 w-6" />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-semibold text-text">
              {SERVER_TYPE_LABELS[server.type]} {server.mcVersion}
            </span>
            <span className="mt-1 block">
              <StatusPill status={server.status} />
            </span>
          </span>
        </div>
        <Button variant="primary" onClick={() => top.copy(address)}>
          <CopyIcon className="h-4 w-4" />
          {top.copied ? 'Copied' : 'Copy address'}
        </Button>
      </div>

      <div className="divide-y divide-border-soft">
        <Row label="Server name">
          {editing === 'name' ? (
            <InlineEdit
              initial={server.name}
              label="Server name"
              onSave={rename}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <>
              <span className="truncate">{server.name}</span>
              <EditButton label="Rename server" onClick={() => setEditing('name')} />
            </>
          )}
        </Row>
        <Row label="Players">
          {editing === 'players' ? (
            <InlineEdit
              initial={maxPlayers === null ? '' : String(maxPlayers)}
              label="Max players"
              inputMode="numeric"
              onSave={setMaxPlayers}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <>
              <span>
                {online}/{maxPlayers ?? '—'} players online
              </span>
              <EditButton label="Change max players" onClick={() => setEditing('players')} />
            </>
          )}
        </Row>
        <Row label="Address">
          <span className="truncate font-mono text-[13px]">{address}</span>
          <button
            type="button"
            onClick={() => row.copy(address)}
            className="flex h-8 items-center gap-1.5 rounded-btn bg-panel-2 px-2.5 text-[13px] text-text-2 transition-colors hover:text-text"
          >
            <CopyIcon className="h-3.5 w-3.5" />
            {row.copied ? 'Copied' : 'Copy'}
          </button>
        </Row>
        <Row label="Java">
          {javaLabel(server.javaPath)} · {formatRam(server.ramMb)}
        </Row>
      </div>
    </section>
  )
}

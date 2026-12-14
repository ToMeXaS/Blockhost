import { useState, type ReactNode } from 'react'
import type { ServerView } from '../../../shared/types'
import { useBackups } from '../hooks/useBackups'
import { api, errorMessage } from '../lib/api'
import type { Section } from '../lib/routes'
import { BackupsIcon, FolderIcon, PropertiesIcon, RestartIcon } from './icons'
import { useToast } from './Toaster'

function Task({
  label,
  icon,
  disabled,
  onClick
}: {
  label: string
  icon: ReactNode
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-btn bg-panel-2 text-text-2 transition-colors hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 [&>svg]:h-5 [&>svg]:w-5"
    >
      {icon}
    </button>
  )
}

export function QuickTasks({
  server,
  onSection
}: {
  server: ServerView
  onSection: (section: Section) => void
}) {
  const toast = useToast()
  const { progress } = useBackups(server.id)
  const [busy, setBusy] = useState(false)
  const backingUp = busy || progress !== null

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true)
    try {
      await action()
      if (done) toast.success(done)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function openFolder() {
    try {
      await api.openFolder(server.id)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  return (
    <section className="rounded-card bg-panel p-5">
      <h2 className="mb-4 text-[15px] font-semibold text-text">Quick tasks</h2>
      <div className="flex flex-wrap gap-3">
        <Task
          label={backingUp ? `Backing up… ${Math.round(progress?.percent ?? 0)}%` : 'Back up now'}
          icon={<BackupsIcon />}
          disabled={backingUp}
          onClick={() => void run(() => api.backupsCreate(server.id), 'Backup created')}
        />
        <Task label="Open server folder" icon={<FolderIcon />} onClick={() => void openFolder()} />
        <Task
          label="Restart"
          icon={<RestartIcon />}
          disabled={busy || backingUp || server.status !== 'running'}
          onClick={() => void run(() => api.restart(server.id))}
        />
        <Task
          label="Open Config"
          icon={<PropertiesIcon />}
          onClick={() => onSection('properties')}
        />
        <Task label="Open Backups" icon={<BackupsIcon />} onClick={() => onSection('backups')} />
      </div>
    </section>
  )
}

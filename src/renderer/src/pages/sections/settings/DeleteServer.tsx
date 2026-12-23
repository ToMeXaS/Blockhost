import { useState, type ReactNode } from 'react'
import type { BackupList, ServerView } from '../../../../../shared/types'
import { useToast } from '../../../components/Toaster'
import { Button } from '../../../components/ui'
import { api, errorMessage } from '../../../lib/api'
import { formatBytes } from '../../../lib/format'
import { SettingRow } from './parts'

/** Removing the server, with a choice of what else to delete. */
export function DeleteServer({ server, onDeleted }: { server: ServerView; onDeleted: () => void }) {
  const toast = useToast()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [keepFiles, setKeepFiles] = useState(true)
  const [backups, setBackups] = useState<BackupList | null>(null)
  const [deleteBackups, setDeleteBackups] = useState(false)
  const [databaseCount, setDatabaseCount] = useState(0)
  const [deleteDatabases, setDeleteDatabases] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const stopped = server.status === 'stopped' || server.status === 'crashed'

  async function remove() {
    setDeleting(true)
    try {
      await api.removeServer(
        server.id,
        keepFiles,
        deleteBackups && backups !== null && backups.items.length > 0,
        deleteDatabases && databaseCount > 0
      )
      onDeleted()
    } catch (err) {
      toast.error(errorMessage(err))
      setDeleting(false)
    }
  }

  function ask() {
    setConfirmDelete(true)
    setKeepFiles(true)
    setDeleteBackups(false)
    setBackups(null)
    setDeleteDatabases(false)
    setDatabaseCount(0)
    api
      .backupsList(server.id)
      .then(setBackups)
      .catch(() => setBackups(null))
    api
      .dbList(server.id)
      .then((list) => setDatabaseCount(list.length))
      .catch(() => setDatabaseCount(0))
  }

  if (!confirmDelete)
    return (
      <SettingRow
        id="delete"
        helper={
          stopped
            ? 'Removes it from Blockhost. You choose whether its world and files go too.'
            : 'Stop the server before deleting it.'
        }
      >
        <Button variant="danger" disabled={!stopped} onClick={ask}>
          Delete server
        </Button>
      </SettingRow>
    )

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <Choice checked={keepFiles} onChange={setKeepFiles}>
          Keep the world and files on disk
          <span className="block break-all font-mono text-xs text-muted">{server.dir}</span>
        </Choice>
        {backups && backups.items.length > 0 && (
          <Choice checked={deleteBackups} onChange={setDeleteBackups}>
            Also delete {backups.items.length} {backups.items.length === 1 ? 'backup' : 'backups'},{' '}
            {formatBytes(backups.items.reduce((sum, b) => sum + b.bytes, 0))}
          </Choice>
        )}
        {databaseCount > 0 && (
          <Choice checked={deleteDatabases} onChange={setDeleteDatabases}>
            Also delete its {databaseCount === 1 ? 'database' : `${databaseCount} databases`}
          </Choice>
        )}
      </div>
      <div className="flex gap-2">
        <Button
          variant="danger-solid"
          disabled={deleting || !stopped}
          onClick={() => void remove()}
        >
          {keepFiles ? 'Remove from Blockhost' : 'Delete server and files'}
        </Button>
        <Button disabled={deleting} onClick={() => setConfirmDelete(false)}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

function Choice({
  checked,
  onChange,
  children
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="flex items-start gap-2.5">
      <input
        type="checkbox"
        className="mt-[3px] h-3.5 w-3.5 shrink-0 accent-accent"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0">{children}</span>
    </label>
  )
}

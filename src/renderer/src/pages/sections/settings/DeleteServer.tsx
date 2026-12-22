import { useState } from 'react'
import type { BackupList, ServerView } from '../../../../../shared/types'
import { useToast } from '../../../components/Toaster'
import { Button } from '../../../components/ui'
import { api, errorMessage } from '../../../lib/api'
import { formatBytes } from '../../../lib/format'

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

  return (
    <section className="rounded-card border border-bad-border bg-bad-bg/40 p-5 space-y-3">
      <h3 className="text-[15px] font-semibold text-danger">Delete server</h3>
      {!confirmDelete ? (
        <Button
          variant="danger"
          disabled={!stopped}
          onClick={() => {
            setConfirmDelete(true)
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
          }}
        >
          Delete…
        </Button>
      ) : (
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm text-text-2">
            <input
              type="checkbox"
              className="accent-accent"
              checked={keepFiles}
              onChange={(e) => setKeepFiles(e.target.checked)}
            />
            Keep the world and files on disk ({server.dir})
          </label>
          {backups && backups.items.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-text-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={deleteBackups}
                onChange={(e) => setDeleteBackups(e.target.checked)}
              />
              Also delete {backups.items.length} {backups.items.length === 1 ? 'backup' : 'backups'}{' '}
              ({formatBytes(backups.items.reduce((sum, b) => sum + b.bytes, 0))})
            </label>
          )}
          {databaseCount > 0 && (
            <label className="flex items-center gap-2 text-sm text-text-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={deleteDatabases}
                onChange={(e) => setDeleteDatabases(e.target.checked)}
              />
              Also delete its databases ({databaseCount})
            </label>
          )}
          <div className="flex gap-2">
            <Button variant="danger" disabled={deleting} onClick={() => void remove()}>
              {keepFiles ? 'Remove from Blockhost' : 'Delete server and files'}
            </Button>
            <Button
              onClick={() => {
                setConfirmDelete(false)
                setDeleteBackups(false)
                setDeleteDatabases(false)
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}
      {!stopped && <p className="text-xs text-faint">Stop the server before deleting it.</p>}
    </section>
  )
}

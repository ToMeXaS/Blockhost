import { useState } from 'react'
import type { ServerView } from '../../../shared/types'
import { useBackupHint } from '../hooks/useBackupHint'
import { useBackups } from '../hooks/useBackups'
import { api, errorMessage } from '../lib/api'
import { formatAgo, formatBytes } from '../lib/format'
import { useToast } from './Toaster'
import { Card, TextLink } from './ui'

/** Backing up from the dashboard, with when the last or next backup is. */
export function BackupCard({
  server,
  onOpenBackups
}: {
  server: ServerView
  onOpenBackups: () => void
}) {
  const toast = useToast()
  const { list, progress } = useBackups(server.id)
  const hint = useBackupHint(server)
  const [busy, setBusy] = useState(false)
  const backingUp = busy || progress !== null

  async function backUp() {
    setBusy(true)
    try {
      await api.backupsCreate(server.id)
      toast.success('Backup created')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const last = list?.items[0]
  // The row below already says when the last one was; the hint adds what's next or went wrong.
  const extra = hint && (hint.warn || hint.text.startsWith('Next')) ? hint : null

  return (
    <Card
      title="Last backup"
      actions={
        <TextLink disabled={backingUp} onClick={() => void backUp()}>
          {backingUp ? `Backing up, ${Math.round(progress?.percent ?? 0)}%` : 'Back up now'}
        </TextLink>
      }
    >
      <div className="text-[13px]">
        {last ? (
          <button
            type="button"
            title="Open Backups"
            onClick={onOpenBackups}
            className="flex w-full justify-between gap-2 text-left hover:underline"
          >
            <span className="first-letter:uppercase">
              {formatAgo(Date.now() - Date.parse(last.createdAt))}
            </span>
            <span className="text-muted">{formatBytes(last.bytes)}</span>
          </button>
        ) : (
          list && <p className="text-muted">No backups yet.</p>
        )}
        {extra && <p className={`mt-1 ${extra.warn ? 'text-warn' : 'text-muted'}`}>{extra.text}</p>}
      </div>
    </Card>
  )
}

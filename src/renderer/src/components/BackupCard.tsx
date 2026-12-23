import { useState } from 'react'
import type { ServerView } from '../../../shared/types'
import { useBackupHint } from '../hooks/useBackupHint'
import { useBackups } from '../hooks/useBackups'
import { api, errorMessage } from '../lib/api'
import { formatAgo, formatBytes } from '../lib/format'
import { useToast } from './Toaster'
import { Button, Card } from './ui'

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
    <Card>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-text">Backups</h2>
          {last ? (
            <button
              type="button"
              title="Open Backups"
              onClick={onOpenBackups}
              className="block text-left text-[13px] leading-[18px] text-muted hover:text-text hover:underline"
            >
              Last one {formatAgo(Date.now() - Date.parse(last.createdAt))},{' '}
              <span className="whitespace-nowrap">{formatBytes(last.bytes)}</span>
            </button>
          ) : (
            list && <p className="text-[13px] leading-[18px] text-muted">None yet</p>
          )}
        </div>
        <Button size="sm" disabled={backingUp} onClick={() => void backUp()}>
          {backingUp ? `Backing up, ${Math.round(progress?.percent ?? 0)}%` : 'Back up now'}
        </Button>
      </div>
      {extra && (
        <p className={`mt-1.5 text-[13px] ${extra.warn ? 'text-warn' : 'text-muted'}`}>
          {extra.text}
        </p>
      )}
    </Card>
  )
}

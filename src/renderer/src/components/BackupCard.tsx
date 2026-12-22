import { useState } from 'react'
import type { ServerView } from '../../../shared/types'
import { useBackupHint } from '../hooks/useBackupHint'
import { useBackups } from '../hooks/useBackups'
import { api, errorMessage } from '../lib/api'
import { useToast } from './Toaster'
import { Button, Card, TextLink } from './ui'

/** Backing up from the dashboard, with when the last or next backup is. */
export function BackupCard({
  server,
  onOpenBackups
}: {
  server: ServerView
  onOpenBackups: () => void
}) {
  const toast = useToast()
  const { progress } = useBackups(server.id)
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

  return (
    <Card
      title="Backups"
      description={
        hint ? <span className={hint.warn ? 'text-warn' : ''}>{hint.text}</span> : undefined
      }
      actions={<TextLink onClick={onOpenBackups}>Open</TextLink>}
    >
      <Button className="w-full" disabled={backingUp} onClick={() => void backUp()}>
        {backingUp ? `Backing up… ${Math.round(progress?.percent ?? 0)}%` : 'Back up now'}
      </Button>
    </Card>
  )
}

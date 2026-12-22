import { useEffect, useState } from 'react'
import type { ServerView } from '../../../shared/types'
import { backupHint } from '../lib/format'
import { useBackups } from './useBackups'

/** Keeps the "Next backup in…" countdown current. */
const REFRESH_MS = 30_000

/** A server's one-line backup status, or null until its backups are known. */
export function useBackupHint(server: ServerView): { text: string; warn: boolean } | null {
  const { list } = useBackups(server.id)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), REFRESH_MS)
    return () => clearInterval(timer)
  }, [])

  if (!list) return null
  return backupHint(list, server.backup?.intervalHours ?? null, server.status === 'running', now)
}

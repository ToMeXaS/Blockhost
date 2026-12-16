import { useCallback, useEffect, useRef, useState } from 'react'
import type { DbEngineStatus } from '../../../shared/types'
import { api } from '../lib/api'

/** The database engine's status, kept up to date; `refresh` asks the engine again. */
export function useDbStatus(): { status: DbEngineStatus | null; refresh: () => Promise<void> } {
  const [status, setStatus] = useState<DbEngineStatus | null>(null)
  // Bumped by every status event, so a slower request can't overwrite a newer event.
  const version = useRef(0)

  const refresh = useCallback(async () => {
    const asked = version.current
    try {
      const s = await api.dbStatus()
      if (version.current === asked) setStatus(s)
    } catch {
      // The next status event brings it up to date.
    }
  }, [])

  useEffect(() => {
    void refresh()
    return api.on('db:status', (s) => {
      version.current++
      setStatus(s)
    })
  }, [refresh])

  return { status, refresh }
}

import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { maxPlayersFrom } from '../lib/dashboard'

/**
 * The server's `max-players`, re-read when `reload` is called and whenever the server becomes
 * `running` (a fresh install only gets the key on its first start).
 */
export function useMaxPlayers(
  serverId: string,
  running: boolean
): { maxPlayers: number | null; reload: () => void } {
  const [maxPlayers, setMaxPlayers] = useState<number | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let alive = true
    api
      .readProperties(serverId)
      .then((entries) => {
        if (alive) setMaxPlayers(maxPlayersFrom(entries))
      })
      .catch(() => {
        if (alive) setMaxPlayers(null)
      })
    return () => {
      alive = false
    }
  }, [serverId, version, running])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { maxPlayers, reload }
}

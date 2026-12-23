import { useEffect, useState } from 'react'
import type { ServerView } from '../../../shared/types'
import { api } from '../lib/api'

/** How many players are on each running server, by server id; missing until known. */
export function useOnlineCounts(servers: ServerView[]): Record<string, number> {
  const [counts, setCounts] = useState<Record<string, number>>({})
  const running = servers
    .filter((s) => s.status === 'running')
    .map((s) => s.id)
    .join(',')

  useEffect(() => {
    const ids = running ? running.split(',') : []
    let alive = true
    const load = (id: string): void => {
      api
        .getPlayers(id)
        .then((lists) => {
          if (alive) setCounts((prev) => ({ ...prev, [id]: lists.online.length }))
        })
        .catch(() => {})
    }
    // Servers that stopped drop out, so an old count can't show when they start again.
    setCounts((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => ids.includes(id))))
    ids.forEach(load)
    const off = api.on('players:changed', (event) => {
      if (ids.includes(event.serverId)) load(event.serverId)
    })
    return () => {
      alive = false
      off()
    }
  }, [running])

  return counts
}

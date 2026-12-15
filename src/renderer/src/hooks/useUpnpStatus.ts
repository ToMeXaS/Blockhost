import { useEffect, useState } from 'react'
import type { UpnpStatus } from '../../../shared/types'
import { api } from '../lib/api'

/** The router-port (UPnP) status of a server, kept up to date. */
export function useUpnpStatus(
  serverId: string,
  refreshKey?: unknown
): [UpnpStatus | null, (status: UpnpStatus) => void] {
  const [status, setStatus] = useState<UpnpStatus | null>(null)

  useEffect(() => setStatus(null), [serverId])

  useEffect(() => {
    let alive = true
    api
      .upnpStatus(serverId)
      .then((s) => {
        if (alive) setStatus(s)
      })
      .catch(() => {})
    const off = api.on('upnp:status', (s) => {
      if (alive && s.serverId === serverId) setStatus(s)
    })
    return () => {
      alive = false
      off()
    }
  }, [serverId, refreshKey])

  return [status, setStatus]
}

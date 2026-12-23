import type { ServerView, UpnpStatus } from '../../../shared/types'

export type InternetAccess =
  { state: 'off' | 'waiting' | 'opening' | 'problem' } | { state: 'ready'; address: string }

/** Whether friends can join over the internet, and where: through playit.gg or the open router. */
export function internetAccess(
  server: Pick<ServerView, 'status' | 'tunnel' | 'upnp'>,
  upnp: UpnpStatus | null
): InternetAccess {
  if (server.tunnel?.enabled && server.tunnel.address)
    return { state: 'ready', address: server.tunnel.address }
  if (server.upnp) {
    if (upnp?.state === 'open' && upnp.address) return { state: 'ready', address: upnp.address }
    if (upnp && ['no-router', 'cgnat', 'error'].includes(upnp.state)) return { state: 'problem' }
    if (upnp?.state === 'opening' || upnp?.state === 'open') return { state: 'opening' }
    return { state: 'waiting' }
  }
  return { state: server.tunnel?.enabled ? 'waiting' : 'off' }
}

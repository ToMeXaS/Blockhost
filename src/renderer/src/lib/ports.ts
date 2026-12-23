import type { ServerView } from '../../../shared/types'

/** The first port from `from` up that none of the servers is set to use. */
export function firstFreePort(from: number, servers: Pick<ServerView, 'port'>[]): number {
  const used = new Set(servers.map((s) => s.port))
  let port = from
  while (used.has(port)) port++
  return port
}

import type { ServerRecord } from '../../shared/types'

export interface StartOnLaunchDeps {
  servers: () => ServerRecord[]
  start: (id: string) => Promise<void>
  onError: (serverId: string, message: string) => void
}

/** Starts every ready server that opted in, one after another; a failure never blocks the rest. */
export async function startOnLaunch(deps: StartOnLaunchDeps): Promise<void> {
  const ids = deps
    .servers()
    .filter((s) => s.startOnLaunch === true && s.installState === 'ready')
    .map((s) => s.id)
  for (const id of ids) {
    try {
      await deps.start(id)
    } catch (err) {
      deps.onError(id, err instanceof Error ? err.message : String(err))
    }
  }
}

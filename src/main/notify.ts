import type { AutoRestartEvent, ServerStatusEvent } from '../shared/types'

export interface CrashNotifierDeps {
  show: (title: string, body: string, onClick: () => void) => void
  serverName: (id: string) => string | undefined
  isWindowFocused: () => boolean
  autoRestartOn: (id: string) => boolean
  /** Restores the window and opens the server. */
  focusServer: (id: string) => void
}

export interface CrashNotifier {
  onStatus(event: ServerStatusEvent): void
  onAutoRestart(event: AutoRestartEvent): void
}

/**
 * Desktop notifications for crashes; the in-app toasts cover a focused window.
 * Call onStatus after the crash watcher has seen the same event.
 */
export function createCrashNotifier(deps: CrashNotifierDeps): CrashNotifier {
  const notify = (id: string, title: (name: string) => string, body: string): void => {
    if (deps.isWindowFocused()) return
    const name = deps.serverName(id)
    if (name === undefined) return
    deps.show(title(name), body, () => deps.focusServer(id))
  }
  // The crash watcher reports giving up just before the matching crashed status.
  const gaveUp = new Set<string>()
  return {
    onStatus(event) {
      if (event.status !== 'crashed') return
      if (gaveUp.delete(event.serverId)) return
      notify(
        event.serverId,
        (name) => `${name} crashed`,
        deps.autoRestartOn(event.serverId)
          ? 'Blockhost will try to restart it.'
          : 'Open Blockhost to see what happened.'
      )
    },
    onAutoRestart(event) {
      if (event.gaveUp) {
        gaveUp.add(event.serverId)
        notify(
          event.serverId,
          (name) => `${name} keeps crashing`,
          'Auto-restart stopped after 4 crashes in 10 minutes.'
        )
      } else if (event.error) {
        notify(event.serverId, (name) => `${name} couldn't restart`, event.error!)
      }
    }
  }
}

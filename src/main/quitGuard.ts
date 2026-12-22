/** What a quit has to deal with first: a restore to wait for, or servers to stop. */
export type QuitBlocker = 'restore' | 'servers'

export function quitBlocker(state: {
  /** The user already agreed to quit. */
  quitting: boolean
  restoring: boolean
  activeServers: number
}): QuitBlocker | null {
  if (state.quitting) return null
  if (state.restoring) return 'restore'
  return state.activeServers > 0 ? 'servers' : null
}

/** Whether closing the window only hides it, leaving the servers up and Blockhost in the tray. */
export function hidesOnClose(state: {
  quitting: boolean
  keepRunning: boolean
  activeServers: number
}): boolean {
  return !state.quitting && state.keepRunning && state.activeServers > 0
}

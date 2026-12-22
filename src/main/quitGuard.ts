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

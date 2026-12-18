/** localStorage key for the id of the server that was open last. */
export const LAST_SERVER_STORAGE_KEY = 'blockhost.lastServer'

/** The server to open on startup: the last one used while it exists, else the first; null when none. */
export function landingServer(ids: string[], lastId: string | null): string | null {
  if (lastId !== null && ids.includes(lastId)) return lastId
  return ids[0] ?? null
}

/** The server after (or before) the open one, wrapping around; null when there are none. */
export function cycleServer(ids: string[], activeId: string | null, step: 1 | -1): string | null {
  if (ids.length === 0) return null
  const index = activeId === null ? -1 : ids.indexOf(activeId)
  if (index < 0) return step === 1 ? ids[0]! : ids[ids.length - 1]!
  return ids[(index + step + ids.length) % ids.length]!
}

/**
 * Where to go once the open server is gone: its nearest following neighbour that still exists,
 * else the nearest preceding one, else the first remaining server; null when none are left.
 */
export function serverAfterRemoval(
  previousIds: string[],
  currentIds: string[],
  removedId: string
): string | null {
  const remaining = new Set(currentIds)
  const index = previousIds.indexOf(removedId)
  if (index >= 0) {
    const after = previousIds.slice(index + 1).find((id) => remaining.has(id))
    if (after) return after
    const before = previousIds
      .slice(0, index)
      .reverse()
      .find((id) => remaining.has(id))
    if (before) return before
  }
  return currentIds[0] ?? null
}

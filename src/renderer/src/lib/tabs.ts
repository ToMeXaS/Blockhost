/** localStorage key for the open server tabs (a JSON array of server ids). */
export const TABS_STORAGE_KEY = 'blockhost.openTabs'

/** The tabs with `id` added at the end, or unchanged if it is already open. */
export function openTab(tabs: string[], id: string): string[] {
  return tabs.includes(id) ? tabs : [...tabs, id]
}

/**
 * The tabs without `id`, and where to go next: `undefined` when the closed tab wasn't the active
 * one (stay put), the right neighbour (else the left) when it was, and `null` when none are left.
 */
export function closeTab(
  tabs: string[],
  id: string,
  activeId: string | null
): { tabs: string[]; next: string | null | undefined } {
  const index = tabs.indexOf(id)
  if (index < 0) return { tabs, next: undefined }
  const rest = tabs.filter((t) => t !== id)
  if (id !== activeId) return { tabs: rest, next: undefined }
  return { tabs: rest, next: rest[index] ?? rest[index - 1] ?? null }
}

/** Tabs whose server still exists, in their original order. */
export function pruneTabs(tabs: string[], existingIds: string[]): string[] {
  const existing = new Set(existingIds)
  return tabs.filter((t) => existing.has(t))
}

/** The tab after (or before) the active one, wrapping around; null when there are no tabs. */
export function cycleTab(tabs: string[], activeId: string | null, step: 1 | -1): string | null {
  if (tabs.length === 0) return null
  const index = activeId === null ? -1 : tabs.indexOf(activeId)
  if (index < 0) return step === 1 ? tabs[0]! : tabs[tabs.length - 1]!
  return tabs[(index + step + tabs.length) % tabs.length]!
}

/** Stored tabs, tolerating missing or malformed data. */
export function parseTabs(raw: string | null): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return [...new Set(value.filter((v): v is string => typeof v === 'string'))]
  } catch {
    return []
  }
}

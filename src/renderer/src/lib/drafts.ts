/** What one part of the Settings page has waiting to be saved. */
export interface DraftStatus {
  count: number
  /** Why it can't be saved yet. */
  blocked?: string
  /** A running server only picks the changes up after a restart. */
  restart?: boolean
}

export interface DraftSummary {
  count: number
  blocked?: string
  restart: boolean
}

export function summarizeDrafts(drafts: DraftStatus[]): DraftSummary {
  const changed = drafts.filter((d) => d.count > 0)
  return {
    count: changed.reduce((sum, d) => sum + d.count, 0),
    blocked: changed.find((d) => d.blocked)?.blocked,
    restart: changed.some((d) => d.restart)
  }
}

export function draftText({ count, blocked, restart }: DraftSummary, serverUp: boolean): string {
  if (blocked) return blocked
  const changes = `${count} unsaved ${count === 1 ? 'change' : 'changes'}`
  if (!restart || !serverUp) return changes
  return `${changes}. ${count === 1 ? 'It applies' : 'They apply'} after a restart.`
}

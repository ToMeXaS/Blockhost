/** How many unsaved changes each open editor holds, so leaving a page can ask first. */
export class UnsavedStore {
  private readonly counts = new Map<string, number>()

  set(editor: string, count: number): void {
    this.counts.set(editor, count)
  }

  remove(editor: string): void {
    this.counts.delete(editor)
  }

  total(): number {
    return [...this.counts.values()].reduce((sum, n) => sum + n, 0)
  }
}

/** The one store the app's editors report to; see `useUnsavedChanges`. */
export const unsavedChanges = new UnsavedStore()

interface PageRoute {
  name: string
  id?: string
  section?: string
}

/** True when going from `from` to `to` closes the page that is open, and its editors with it. */
export function leavesPage(from: PageRoute, to: PageRoute): boolean {
  return from.name !== to.name || from.id !== to.id || from.section !== to.section
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ServerView } from '../../../shared/types'
import { useToast } from '../components/Toaster'
import { errorMessage } from '../lib/api'
import { summarizeDrafts, type DraftStatus, type DraftSummary } from '../lib/drafts'
import { useUnsavedChanges } from './useUnsavedChanges'

interface DraftActions {
  /** Rejects when the changes couldn't be saved; they then stay unsaved. */
  save: () => Promise<{ warning?: string } | void>
  discard: () => void
}

/** Where the parts of the Settings page report what they have waiting to be saved. */
export interface DraftRegistry {
  report: (id: string, status: DraftStatus) => void
  setActions: (id: string, actions: DraftActions) => void
  remove: (id: string) => void
}

export interface Drafts {
  registry: DraftRegistry
  statuses: Record<string, DraftStatus>
  summary: DraftSummary
  saving: boolean
  save: () => Promise<void>
  discard: () => void
}

/** Collects every unsaved change on the Settings page, so one button saves them all. */
export function useDrafts(server: ServerView, onSaved: () => void): Drafts {
  const toast = useToast()
  const [statuses, setStatuses] = useState<Record<string, DraftStatus>>({})
  const [saving, setSaving] = useState(false)
  const actions = useRef(new Map<string, DraftActions>())

  const registry = useMemo<DraftRegistry>(
    () => ({
      report: (id, status) => setStatuses((prev) => ({ ...prev, [id]: status })),
      setActions: (id, next) => void actions.current.set(id, next),
      remove: (id) => {
        actions.current.delete(id)
        setStatuses(({ [id]: _, ...rest }) => rest)
      }
    }),
    []
  )

  const summary = summarizeDrafts(Object.values(statuses))
  useUnsavedChanges(summary.count)
  const changed = Object.keys(statuses).filter((id) => statuses[id]!.count > 0)

  async function save() {
    setSaving(true)
    const warnings: string[] = []
    let failure: string | null = null
    for (const id of changed) {
      try {
        const result = await actions.current.get(id)?.save()
        if (result?.warning) warnings.push(result.warning)
      } catch (err) {
        failure ??= errorMessage(err)
      }
    }
    setSaving(false)
    onSaved()
    const up = server.status !== 'stopped' && server.status !== 'crashed'
    if (failure) toast.error(failure)
    else toast.success(summary.restart && up ? 'Saved. Restart the server to apply it.' : 'Saved.')
    for (const warning of warnings) toast.warn(warning)
  }

  const discard = useCallback(() => {
    for (const { discard: undo } of actions.current.values()) undo()
  }, [])

  return { registry, statuses, summary, saving, save, discard }
}

/** Adds one part's unsaved changes to the page's save bar for as long as it is mounted. */
export function useDraft(
  registry: DraftRegistry,
  id: string,
  { count, blocked, restart }: DraftStatus,
  actions: DraftActions
): void {
  useEffect(() => registry.setActions(id, actions))
  useEffect(
    () => registry.report(id, { count, blocked, restart }),
    [registry, id, count, blocked, restart]
  )
  useEffect(() => () => registry.remove(id), [registry, id])
}

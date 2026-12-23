import { useEffect, useMemo, useState } from 'react'
import type { PropertyEntry, ServerView } from '../../../shared/types'
import { api, errorMessage } from '../lib/api'
import { applyPropertyEdits, editProperty, type PropertyEdits } from '../lib/propertyEdits'
import { useDraft, type DraftRegistry } from './useDrafts'

const NO_EDITS: PropertyEdits = new Map()

export interface PropertyDraft {
  /** The file with the unsaved changes on top; null until it is read. */
  entries: PropertyEntry[] | null
  edits: PropertyEdits
  error: string | null
  /** Null removes the key. */
  set: (key: string, value: string | null) => void
}

/** Unsaved changes to server.properties, shared by Game rules and Server listing. */
export function usePropertyDraft(registry: DraftRegistry, server: ServerView): PropertyDraft {
  const [saved, setSaved] = useState<PropertyEntry[] | null>(null)
  const [edits, setEdits] = useState<PropertyEdits>(NO_EDITS)
  const [error, setError] = useState<string | null>(null)
  // The server writes the full file while it starts, so it is read again once it runs.
  const running = server.status === 'running'

  useEffect(() => {
    let alive = true
    api
      .readProperties(server.id)
      .then((entries) => {
        if (!alive) return
        setSaved(entries)
        setError(null)
      })
      .catch((err) => alive && setError(errorMessage(err)))
    return () => {
      alive = false
    }
  }, [server.id, running])

  useDraft(
    registry,
    'properties',
    { count: edits.size, restart: true },
    {
      save: async () => {
        // On top of the file as it is now, so changes made elsewhere since aren't undone.
        const next = applyPropertyEdits(await api.readProperties(server.id), edits)
        await api.writeProperties(server.id, next)
        setSaved(next)
        setEdits(NO_EDITS)
      },
      discard: () => setEdits(NO_EDITS)
    }
  )

  const entries = useMemo(() => saved && applyPropertyEdits(saved, edits), [saved, edits])
  return {
    entries,
    edits,
    error,
    set: (key, value) => setEdits((prev) => editProperty(prev, saved ?? [], key, value))
  }
}

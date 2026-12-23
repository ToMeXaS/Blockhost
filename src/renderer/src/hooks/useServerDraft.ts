import { useEffect, useMemo, useState } from 'react'
import type { ServerPatch, ServerView } from '../../../shared/types'
import { api } from '../lib/api'
import {
  patchNeedsRestart,
  serverSettings,
  settingsPatch,
  settingsProblem,
  type ServerSettings
} from '../lib/serverDraft'
import { useDraft, type DraftRegistry } from './useDrafts'

export interface ServerDraft {
  /** What is saved now. */
  saved: ServerSettings
  /** What the page shows: saved, with the unsaved changes on top. */
  values: ServerSettings
  patch: ServerPatch
  set: (changes: Partial<ServerSettings>) => void
}

/** Unsaved changes to the settings Blockhost itself keeps for a server. */
export function useServerDraft(registry: DraftRegistry, server: ServerView): ServerDraft {
  const [saved, setSaved] = useState(() => serverSettings(server))
  const [edits, setEdits] = useState<Partial<ServerSettings>>({})
  useEffect(() => setSaved(serverSettings(server)), [server])

  const values = useMemo(() => ({ ...saved, ...edits }), [saved, edits])
  const patch = useMemo(() => settingsPatch(saved, values), [saved, values])

  useDraft(
    registry,
    'server',
    {
      count: Object.keys(patch).length,
      blocked: settingsProblem(values),
      restart: patchNeedsRestart(patch)
    },
    {
      save: async () => {
        const result = await api.updateServer(server.id, patch)
        setSaved(serverSettings(result.server))
        setEdits({})
        return result
      },
      discard: () => setEdits({})
    }
  )

  return {
    saved,
    values,
    patch,
    set: (changes) => setEdits((prev) => ({ ...prev, ...changes }))
  }
}

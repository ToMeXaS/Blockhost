import { useState } from 'react'
import { api } from '../lib/api'
import { useDraft, type DraftRegistry } from './useDrafts'
import { refreshServerIcon } from './useServerIcon'

/** An unsaved server icon: base64 PNG, null to remove the current one, undefined for no change. */
export type IconEdit = string | null | undefined

export interface IconDraft {
  edit: IconEdit
  set: (edit: IconEdit) => void
}

export function useIconDraft(registry: DraftRegistry, serverId: string): IconDraft {
  const [edit, set] = useState<IconEdit>(undefined)
  useDraft(
    registry,
    'icon',
    { count: edit === undefined ? 0 : 1, restart: true },
    {
      save: async () => {
        if (edit === undefined) return
        await api.setIcon(serverId, edit)
        refreshServerIcon(serverId)
        set(undefined)
      },
      discard: () => set(undefined)
    }
  )
  return { edit, set }
}

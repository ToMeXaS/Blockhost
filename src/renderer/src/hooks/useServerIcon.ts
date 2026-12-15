import { useSyncExternalStore } from 'react'
import { api } from '../lib/api'

const cache = new Map<string, string | null>()
const inflight = new Set<string>()
/** Ids refreshed while a fetch was in flight; that fetch may predate the change, so refetch. */
const dirty = new Set<string>()
const listeners = new Set<() => void>()

function notify(): void {
  for (const l of listeners) l()
}

function load(id: string): void {
  if (inflight.has(id)) return
  inflight.add(id)
  api
    .getIcon(id)
    .catch(() => null)
    .then((icon) => {
      cache.set(id, icon)
      inflight.delete(id)
      notify()
      if (dirty.delete(id)) load(id)
    })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Refetches a server's icon (after set/clear) and updates every ServerIcon showing it. */
export function refreshServerIcon(id: string): void {
  if (inflight.has(id)) dirty.add(id)
  else load(id)
}

export function useServerIcon(id: string | undefined): string | null {
  return useSyncExternalStore(subscribe, () => {
    if (!id) return null
    if (!cache.has(id)) {
      // Defer so we never set state during render.
      queueMicrotask(() => {
        if (!cache.has(id)) load(id)
      })
      return null
    }
    return cache.get(id) ?? null
  })
}

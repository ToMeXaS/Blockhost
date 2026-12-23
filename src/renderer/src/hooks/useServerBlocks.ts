import { useSyncExternalStore } from 'react'
import { assignBlocks, type BlockId } from '../lib/blocks'

const STORAGE_KEY = 'blockhost.blocks'
const listeners = new Set<() => void>()
let blocks: Record<string, BlockId> = {}

function readSaved(): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? (saved as Record<string, string>) : {}
  } catch {
    return {}
  }
}

/** Gives every server in the list a block and remembers it. Call when the list changes. */
export function syncServerBlocks(serverIds: string[]): void {
  blocks = assignBlocks(serverIds, { ...readSaved(), ...blocks })
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(blocks))
  } catch {
    // Storage unavailable: the blocks are worked out again next time.
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The block that stands in for a server without its own icon; undefined until the list is in. */
export function useServerBlock(serverId: string | undefined): BlockId | undefined {
  return useSyncExternalStore(subscribe, () => (serverId ? blocks[serverId] : undefined))
}

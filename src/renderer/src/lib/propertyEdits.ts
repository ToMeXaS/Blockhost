import type { PropertyEntry } from '../../../shared/types'
import { propertyDefault } from './propertyCatalog'

/** Unsaved changes to server.properties: the new value per key, or null to remove the key. */
export type PropertyEdits = ReadonlyMap<string, string | null>

/** Sets a value (null removes the key); a value that is back to what's saved stops being an edit. */
export function editProperty(
  edits: PropertyEdits,
  saved: PropertyEntry[],
  key: string,
  value: string | null
): PropertyEdits {
  const inFile = saved.find((e) => e.key === key)
  const next = new Map(edits)
  const unchanged =
    value === null ? !inFile : value === (inFile ? inFile.value : propertyDefault(key))
  if (unchanged) next.delete(key)
  else next.set(key, value)
  return next
}

/** The entries with the edits made to them; keys nobody edited are left as they are. */
export function applyPropertyEdits(
  entries: PropertyEntry[],
  edits: PropertyEdits
): PropertyEntry[] {
  const known = new Set(entries.map((e) => e.key))
  const kept = entries.flatMap((entry) => {
    const edit = edits.get(entry.key)
    if (edit === undefined) return [entry]
    return edit === null ? [] : [{ key: entry.key, value: edit }]
  })
  const added = [...edits].flatMap(([key, value]) =>
    value === null || known.has(key) ? [] : [{ key, value }]
  )
  return [...kept, ...added]
}

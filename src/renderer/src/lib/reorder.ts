/** Returns a copy of `list` with the item at `from` moved to index `to` (unchanged copy if either is out of range). */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  if (from < 0 || from >= list.length || to < 0 || to >= list.length) return next
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/** Final index of the dragged item at `from` when dropped `before`/`after` the item at `target`. */
export function dropIndex(from: number, target: number, side: 'before' | 'after'): number {
  const insertAt = side === 'before' ? target : target + 1
  return insertAt > from ? insertAt - 1 : insertAt
}

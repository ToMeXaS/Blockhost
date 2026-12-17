// Keyboard navigation for a list of options where some may be disabled (the themed Select).

/** The first or last enabled option, or -1 when none is enabled. */
export function edgeIndex(disabled: boolean[], edge: 'first' | 'last'): number {
  if (edge === 'first') return disabled.findIndex((d) => !d)
  return disabled.findLastIndex((d) => !d)
}

/**
 * Moves `step` options from `from` (no wrapping, like a native select). Lands on the nearest
 * enabled option in the direction of travel, else the nearest one behind, else stays put.
 * With nothing active (`from` -1) it starts at the first or last enabled option.
 */
export function moveIndex(disabled: boolean[], from: number, step: number): number {
  if (from < 0) return edgeIndex(disabled, step < 0 ? 'last' : 'first')
  const target = Math.min(disabled.length - 1, Math.max(0, from + step))
  const dir = step < 0 ? -1 : 1
  for (let i = target; i >= 0 && i < disabled.length; i += dir) if (!disabled[i]) return i
  for (let i = target - dir; i >= 0 && i < disabled.length; i -= dir) if (!disabled[i]) return i
  return from
}

/**
 * Type-ahead: the next enabled option whose label starts with `query`. A single letter (or the
 * same letter repeated) cycles through matches after the active option; a longer prefix may
 * keep the active option if it still matches. -1 when nothing matches.
 */
export function typeAheadIndex(
  labels: string[],
  disabled: boolean[],
  query: string,
  active: number
): number {
  let q = query.toLowerCase()
  if (!q) return -1
  const cycling = [...q].every((c) => c === q[0])
  if (cycling) q = q[0]
  const start = cycling ? active + 1 : Math.max(0, active)
  for (let n = 0; n < labels.length; n++) {
    const i = (start + n) % labels.length
    if (!disabled[i] && labels[i].toLowerCase().startsWith(q)) return i
  }
  return -1
}

/**
 * Keeps an active index valid after the options changed: in range and on an enabled option
 * (the nearest one after it, else before it). -1 when no option is enabled.
 */
export function clampIndex(disabled: boolean[], index: number): number {
  if (index < 0) return edgeIndex(disabled, 'first')
  if (index >= disabled.length) return edgeIndex(disabled, 'last')
  for (let i = index; i < disabled.length; i++) if (!disabled[i]) return i
  for (let i = index - 1; i >= 0; i--) if (!disabled[i]) return i
  return -1
}

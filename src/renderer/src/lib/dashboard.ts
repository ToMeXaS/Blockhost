import type { PropertyEntry } from '../../../shared/types'
import type { LogLevel } from './logLevel'
import { MAX_TPS, type ChartPoint } from './stats'

/** `max-players` from server.properties, or null when missing or not a number. */
export function maxPlayersFrom(entries: PropertyEntry[]): number | null {
  const raw = entries.find((e) => e.key === 'max-players')?.value
  const n = raw === undefined ? Number.NaN : Number(raw)
  return Number.isInteger(n) ? n : null
}

/**
 * All entries with one key changed (or appended). servers:writeProperties replaces the whole file,
 * so a single edit must send every entry back.
 */
export function withProperty(
  entries: PropertyEntry[],
  key: string,
  value: string
): PropertyEntry[] {
  return entries.some((e) => e.key === key)
    ? entries.map((e) => (e.key === key ? { key, value } : e))
    : [...entries, { key, value }]
}

const RUN_START = '[Blockhost] Starting'

/** Warnings and errors in the current run: everything after the last "[Blockhost] Starting" line. */
export function countIssues(lines: { text: string; level: LogLevel }[]): {
  warnings: number
  errors: number
} {
  let from = 0
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]!.text.startsWith(RUN_START)) {
      from = i + 1
      break
    }
  }
  let warnings = 0
  let errors = 0
  for (let i = from; i < lines.length; i++) {
    if (lines[i]!.level === 'warn') warnings++
    else if (lines[i]!.level === 'error') errors++
  }
  return { warnings, errors }
}

export type UsageMetric = 'cpu' | 'ram' | 'tps'

export function usageValues(data: ChartPoint[], metric: UsageMetric): (number | null)[] {
  return data.map((d) => (metric === 'cpu' ? d.cpu : metric === 'ram' ? d.mem : d.tps))
}

export function usageMax(metric: UsageMetric): number {
  return metric === 'tps' ? MAX_TPS : 100
}

export function usageTooltip(
  metric: UsageMetric,
  value: number | null,
  allocatedMb: number
): { title: string; value: string; detail?: string } {
  if (metric === 'tps') {
    return { title: 'Ticks per second', value: value === null ? '—' : `${value.toFixed(1)} TPS` }
  }
  const title = metric === 'cpu' ? 'CPU usage' : 'Memory usage'
  if (value === null) return { title, value: '—' }
  const pct = `${Math.round(value)}%`
  if (metric === 'cpu') return { title, value: pct }
  const usedMb = Math.round((value / 100) * allocatedMb)
  return { title, value: pct, detail: `${usedMb} MB / ${allocatedMb} MB` }
}

/** Points for each unbroken run of values, mapped into the chart box (x across, y down). */
export function chartSegments(
  values: (number | null)[],
  max: number,
  box: { width: number; top: number; bottom: number }
): { x: number; y: number }[][] {
  const last = Math.max(1, values.length - 1)
  const segments: { x: number; y: number }[][] = []
  let current: { x: number; y: number }[] = []
  values.forEach((v, i) => {
    if (v === null) {
      if (current.length) segments.push(current)
      current = []
      return
    }
    const ratio = Math.min(1, Math.max(0, v / max))
    current.push({ x: (i / last) * box.width, y: box.bottom - ratio * (box.bottom - box.top) })
  })
  if (current.length) segments.push(current)
  return segments
}

/** An SVG path through the points, smoothed with Catmull-Rom curves. */
export function smoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return ''
  const [first] = points
  if (points.length === 1) return `M${first!.x} ${first!.y} L${first!.x} ${first!.y}`
  let d = `M${first!.x} ${first!.y}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!
    const p1 = points[i]!
    const p2 = points[i + 1]!
    const p3 = points[Math.min(points.length - 1, i + 2)]!
    const c1x = p1.x + (p2.x - p0.x) / 6
    const c1y = p1.y + (p2.y - p0.y) / 6
    const c2x = p2.x - (p3.x - p1.x) / 6
    const c2y = p2.y - (p3.y - p1.y) / 6
    d += ` C${c1x} ${c1y} ${c2x} ${c2y} ${p2.x} ${p2.y}`
  }
  return d
}

import type { StatsPoint } from '../../../shared/types'
import type { UsageMetric } from './dashboard'
import { formatRam } from './format'
import { bucketAverages, formatGb, MAX_TPS, tpsHealth, type TpsHealth } from './stats'

export interface Vital {
  id: UsageMetric
  label: string
  value: string
  /** What follows the number, shown lighter: " %", " of 8 GB". Empty with nothing to show. */
  unit: string
}

const NONE = '—'
/** A list this long still fits the dashboard without searching. */
const PLAYERS_WITHOUT_SEARCH = 8

export const needsPlayerSearch = (online: number): boolean => online > PLAYERS_WITHOUT_SEARCH

/** How hard the server is working right now; dashes stand for anything not known yet. */
export function vitals({
  ramMb,
  tpsSupported,
  latest
}: {
  ramMb: number
  tpsSupported: boolean
  latest: StatsPoint | undefined
}): Vital[] {
  const cpu = latest?.cpu ?? null
  const memBytes = latest?.memBytes ?? null
  const tps = latest?.tps ?? null
  const vital = (id: UsageMetric, label: string, value: string | null, unit: string): Vital => ({
    id,
    label,
    value: value ?? NONE,
    unit: value === null ? '' : unit
  })
  const list = [
    vital('cpu', 'Processor', cpu === null ? null : String(Math.round(cpu)), ' %'),
    vital('ram', 'Memory', memBytes === null ? null : formatGb(memBytes), ` of ${formatRam(ramMb)}`)
  ]
  if (tpsSupported)
    list.push(
      vital('tps', 'Game speed', tps === null ? null : tps.toFixed(1), ` of ${MAX_TPS} TPS`)
    )
  return list
}

const VERDICTS: Record<TpsHealth, { text: string; tone: 'ok' | 'warn' | 'bad' }> = {
  healthy: { text: 'Running smoothly', tone: 'ok' },
  lagging: { text: 'A bit slow', tone: 'warn' },
  struggling: { text: 'Struggling to keep up', tone: 'bad' }
}
const VERDICT_WINDOW_MS = 60_000

/** The last minute's game speed in words; null when the server hasn't reported any. */
export function tpsVerdict(
  points: StatsPoint[]
): { text: string; tone: 'ok' | 'warn' | 'bad' } | null {
  const end = points.at(-1)?.at ?? 0
  const [tps] = bucketAverages(points, end, (pt) => pt.tps, 1, VERDICT_WINDOW_MS)
  return tps === null || tps === undefined ? null : VERDICTS[tpsHealth(tps)]
}

const HISTORY_SLOTS = 60

/** The last hour of player counts with the chart's top; null when nobody was on. */
export function playerHistory(
  points: StatsPoint[],
  maxPlayers: number | null
): { values: (number | null)[]; max: number } | null {
  const values = bucketAverages(points, points.at(-1)?.at ?? 0, (pt) => pt.players, HISTORY_SLOTS)
  const peak = Math.max(0, ...values.map((v) => v ?? 0))
  if (peak <= 0) return null
  // One above the busiest moment: against a limit of 200, three players would be a flat line.
  return { values, max: Math.min(maxPlayers ?? Infinity, Math.ceil(peak) + 1) }
}

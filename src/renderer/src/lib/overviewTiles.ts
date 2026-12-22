import type { StatsPoint } from '../../../shared/types'
import type { UsageMetric } from './dashboard'
import { formatRam } from './format'
import { bucketAverages, formatGb, MAX_TPS, memPercent } from './stats'

export interface OverviewTile {
  id: 'players' | UsageMetric
  label: string
  value: string
  /** What follows the number, shown lighter: "%", "/20". Empty with nothing to show. */
  unit: string
}

const NONE = '—'
/** A list this long still fits the dashboard card without searching. */
const PLAYERS_WITHOUT_SEARCH = 8

export const needsPlayerSearch = (online: number): boolean => online > PLAYERS_WITHOUT_SEARCH

/** The dashboard's top row of numbers; dashes stand for anything not known right now. */
export function overviewTiles({
  running,
  online,
  maxPlayers,
  ramMb,
  tpsSupported,
  latest
}: {
  running: boolean
  online: number
  maxPlayers: number | null
  ramMb: number
  tpsSupported: boolean
  latest: StatsPoint | undefined
}): OverviewTile[] {
  const now = running ? latest : undefined
  const cpu = now?.cpu ?? null
  const memBytes = now?.memBytes ?? null
  const tps = now?.tps ?? null
  const tile = (
    id: OverviewTile['id'],
    label: string,
    value: string | null,
    unit = ''
  ): OverviewTile => ({ id, label, value: value ?? NONE, unit: value === null ? '' : unit })
  const tiles = [
    tile('players', 'Players', running ? String(online) : null, `/${maxPlayers ?? NONE}`),
    tile('cpu', 'CPU', cpu === null ? null : String(Math.round(cpu)), '%'),
    tile('ram', 'RAM', memBytes === null ? null : formatGb(memBytes), `/${formatRam(ramMb)}`)
  ]
  if (tpsSupported) tiles.push(tile('tps', 'TPS', tps === null ? null : tps.toFixed(1)))
  return tiles
}

export const VITAL_BARS = 36
export const VITAL_LEVELS = 10

/**
 * The last hour of one number as bar heights from 0 to `VITAL_LEVELS`, oldest first. Null is a
 * slot with nothing recorded; anything above zero shows at least one level.
 */
export function vitalBars(
  points: StatsPoint[],
  metric: OverviewTile['id'],
  { ramMb, maxPlayers }: { ramMb: number; maxPlayers: number | null }
): (number | null)[] {
  const read: Record<OverviewTile['id'], (pt: StatsPoint) => number | null> = {
    players: (pt) => pt.players,
    cpu: (pt) => pt.cpu,
    ram: (pt) => (pt.memBytes === null ? null : memPercent(pt.memBytes, ramMb)),
    tps: (pt) => pt.tps
  }
  const values = bucketAverages(points, points.at(-1)?.at ?? 0, read[metric], VITAL_BARS)
  const top =
    metric === 'players'
      ? maxPlayers || Math.max(1, ...values.map((v) => v ?? 0))
      : metric === 'tps'
        ? MAX_TPS
        : 100
  return values.map((v) => {
    if (v === null || v <= 0) return v === null ? null : 0
    return Math.min(VITAL_LEVELS, Math.max(1, Math.round((v / top) * VITAL_LEVELS)))
  })
}

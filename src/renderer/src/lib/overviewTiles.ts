import type { StatsPoint } from '../../../shared/types'
import type { UsageMetric } from './dashboard'
import { formatRam } from './format'
import { formatGb } from './stats'

export interface OverviewTile {
  id: 'players' | UsageMetric
  label: string
  value: string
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
  const tiles: OverviewTile[] = [
    { id: 'players', label: 'Players', value: running ? `${online}/${maxPlayers ?? NONE}` : NONE },
    { id: 'cpu', label: 'CPU', value: cpu === null ? NONE : `${Math.round(cpu)}%` },
    {
      id: 'ram',
      label: 'RAM',
      value: memBytes === null ? NONE : `${formatGb(memBytes)}/${formatRam(ramMb)}`
    }
  ]
  if (tpsSupported)
    tiles.push({ id: 'tps', label: 'TPS', value: tps === null ? NONE : tps.toFixed(1) })
  return tiles
}

import { describe, expect, it } from 'vitest'
import type { StatsPoint } from '../../../shared/types'
import {
  needsPlayerSearch,
  overviewTiles,
  VITAL_BARS,
  VITAL_LEVELS,
  vitalBars
} from './overviewTiles'

const GB = 1024 ** 3
const point = (extra: Partial<StatsPoint> = {}): StatsPoint =>
  ({ at: 1, cpu: 12.4, memBytes: 4 * GB, tps: 19.96, players: 3, ...extra }) as StatsPoint

const base = {
  running: true,
  online: 3,
  maxPlayers: 20,
  ramMb: 8192,
  tpsSupported: true,
  latest: point()
}
const values = (input: Parameters<typeof overviewTiles>[0]) =>
  Object.fromEntries(overviewTiles(input).map((t) => [t.id, t.value + t.unit]))

describe('overviewTiles', () => {
  it('shows the latest numbers of a running server', () => {
    expect(values(base)).toEqual({ players: '3/20', cpu: '12%', ram: '4.0/8 GB', tps: '20.0' })
  })

  it('leaves TPS out when the server cannot report it', () => {
    expect(overviewTiles({ ...base, tpsSupported: false }).map((t) => t.id)).toEqual([
      'players',
      'cpu',
      'ram'
    ])
  })

  it('shows dashes instead of old numbers once the server is stopped', () => {
    expect(values({ ...base, running: false, tpsSupported: false })).toEqual({
      players: '—',
      cpu: '—',
      ram: '—'
    })
  })

  it('shows dashes for numbers that have not arrived', () => {
    expect(values({ ...base, latest: undefined, maxPlayers: null })).toEqual({
      players: '3/—',
      cpu: '—',
      ram: '—',
      tps: '—'
    })
    expect(values({ ...base, latest: point({ cpu: null, tps: null }) })).toMatchObject({
      cpu: '—',
      tps: '—'
    })
  })
})

describe('needsPlayerSearch', () => {
  it('starts once the list is longer than eight', () => {
    expect(needsPlayerSearch(8)).toBe(false)
    expect(needsPlayerSearch(9)).toBe(true)
  })
})

describe('vitalBars', () => {
  const MINUTE = 60_000
  const end = 60 * MINUTE
  const bars = (points: StatsPoint[], metric: Parameters<typeof vitalBars>[1]) =>
    vitalBars(points, metric, { ramMb: 8192, maxPlayers: 20 })

  it('has one bar per slot of the last hour, with gaps where nothing was recorded', () => {
    const result = bars([point({ at: end, cpu: 50 })], 'cpu')
    expect(result).toHaveLength(VITAL_BARS)
    expect(result.at(-1)).toBe(VITAL_LEVELS / 2)
    expect(result.slice(0, -1).every((b) => b === null)).toBe(true)
  })

  it('scales each metric to its own limit', () => {
    const full = [point({ at: end, cpu: 100, memBytes: 8 * GB, tps: 20, players: 20 })]
    for (const metric of ['cpu', 'ram', 'tps', 'players'] as const)
      expect(bars(full, metric).at(-1)).toBe(VITAL_LEVELS)
  })

  it('keeps small values visible and zero empty', () => {
    expect(bars([point({ at: end, players: 1 })], 'players').at(-1)).toBe(1)
    expect(bars([point({ at: end, cpu: 0.4 })], 'cpu').at(-1)).toBe(1)
    expect(bars([point({ at: end, players: 0 })], 'players').at(-1)).toBe(0)
  })

  it('never goes past the top', () => {
    expect(bars([point({ at: end, memBytes: 9 * GB })], 'ram').at(-1)).toBe(VITAL_LEVELS)
  })

  it('scales players to the busiest moment when the limit is unknown', () => {
    const points = [point({ at: end - 30 * MINUTE, players: 4 }), point({ at: end, players: 2 })]
    const result = vitalBars(points, 'players', { ramMb: 8192, maxPlayers: null })
    expect(Math.max(...result.map((b) => b ?? 0))).toBe(VITAL_LEVELS)
    expect(result.at(-1)).toBe(VITAL_LEVELS / 2)
  })

  it('is all gaps without points', () => {
    expect(bars([], 'cpu').every((b) => b === null)).toBe(true)
  })
})

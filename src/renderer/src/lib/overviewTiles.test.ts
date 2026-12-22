import { describe, expect, it } from 'vitest'
import type { StatsPoint } from '../../../shared/types'
import { needsPlayerSearch, overviewTiles } from './overviewTiles'

const GB = 1024 ** 3
const point = (extra: Partial<StatsPoint> = {}): StatsPoint =>
  ({ at: 1, cpu: 12.4, memBytes: 4 * GB, tps: 19.96, ...extra }) as StatsPoint

const base = {
  running: true,
  online: 3,
  maxPlayers: 20,
  ramMb: 8192,
  tpsSupported: true,
  latest: point()
}
const values = (input: Parameters<typeof overviewTiles>[0]) =>
  Object.fromEntries(overviewTiles(input).map((t) => [t.id, t.value]))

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

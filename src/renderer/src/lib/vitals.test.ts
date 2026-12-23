import { describe, expect, it } from 'vitest'
import type { StatsPoint } from '../../../shared/types'
import { needsPlayerSearch, playerHistory, tpsVerdict, vitals } from './vitals'

const GB = 1024 ** 3
const point = (extra: Partial<StatsPoint> = {}): StatsPoint =>
  ({ at: 1, cpu: 12.4, memBytes: 4 * GB, tps: 19.96, players: 3, ...extra }) as StatsPoint

const base = { ramMb: 8192, tpsSupported: true, latest: point() }
const values = (input: Parameters<typeof vitals>[0]) =>
  Object.fromEntries(vitals(input).map((v) => [v.id, v.value + v.unit]))

describe('vitals', () => {
  it('shows the latest numbers', () => {
    expect(values(base)).toEqual({ cpu: '12 %', ram: '4.0 of 8 GB', tps: '20.0 of 20 TPS' })
  })

  it('leaves the game speed out when the server cannot report it', () => {
    expect(vitals({ ...base, tpsSupported: false }).map((v) => v.id)).toEqual(['cpu', 'ram'])
  })

  it('shows dashes for numbers that have not arrived', () => {
    expect(values({ ...base, latest: undefined })).toEqual({ cpu: '—', ram: '—', tps: '—' })
    expect(values({ ...base, latest: point({ cpu: null, tps: null }) })).toMatchObject({
      cpu: '—',
      tps: '—'
    })
  })
})

describe('tpsVerdict', () => {
  const now = 10 * 60_000
  const at = (secondsAgo: number, tps: number | null) => point({ at: now - secondsAgo * 1000, tps })

  it('puts the last minute into words', () => {
    expect(tpsVerdict([at(5, 20)])).toEqual({ text: 'Running smoothly', tone: 'ok' })
    expect(tpsVerdict([at(5, 16)])).toEqual({ text: 'A bit slow', tone: 'warn' })
    expect(tpsVerdict([at(5, 9)])).toEqual({ text: 'Struggling to keep up', tone: 'bad' })
  })

  it('averages the last minute, so one slow second does not raise an alarm', () => {
    expect(tpsVerdict([at(30, 20), at(20, 20), at(10, 20), at(0, 14)])?.tone).toBe('ok')
    // A slow start an hour ago no longer counts.
    expect(tpsVerdict([at(500, 2), at(0, 20)])?.tone).toBe('ok')
  })

  it('says nothing without a reading', () => {
    expect(tpsVerdict([])).toBeNull()
    expect(tpsVerdict([at(0, null)])).toBeNull()
  })
})

describe('playerHistory', () => {
  const MINUTE = 60_000
  const end = 60 * MINUTE

  it('is null when nobody was on, so no empty chart shows', () => {
    expect(playerHistory([], 20)).toBeNull()
    expect(playerHistory([point({ at: end, players: 0 })], 20)).toBeNull()
  })

  it('has the last hour and a top that leaves small counts readable', () => {
    const history = playerHistory(
      [point({ at: end - 5 * MINUTE, players: 2 }), point({ at: end, players: 3 })],
      200
    )
    expect(history?.values.at(-1)).toBe(3)
    expect(history?.max).toBe(4)
  })

  it('never puts the top above the player limit', () => {
    expect(playerHistory([point({ at: end, players: 2 })], 2)?.max).toBe(2)
  })
})

describe('needsPlayerSearch', () => {
  it('starts once the list is longer than eight', () => {
    expect(needsPlayerSearch(8)).toBe(false)
    expect(needsPlayerSearch(9)).toBe(true)
  })
})

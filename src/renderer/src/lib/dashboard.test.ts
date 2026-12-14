import { describe, expect, it } from 'vitest'
import type { ChartPoint } from './stats'
import {
  chartSegments,
  countIssues,
  maxPlayersFrom,
  smoothPath,
  usageMax,
  usageTooltip,
  usageValues,
  withProperty
} from './dashboard'

describe('maxPlayersFrom', () => {
  it('reads max-players as an integer', () => {
    expect(maxPlayersFrom([{ key: 'max-players', value: '20' }])).toBe(20)
    expect(maxPlayersFrom([{ key: 'max-players', value: 'lots' }])).toBeNull()
    expect(maxPlayersFrom([])).toBeNull()
  })
})

describe('withProperty', () => {
  it('changes one key and keeps every other entry in order', () => {
    const entries = [
      { key: 'motd', value: 'hi' },
      { key: 'max-players', value: '20' }
    ]
    expect(withProperty(entries, 'max-players', '30')).toEqual([
      { key: 'motd', value: 'hi' },
      { key: 'max-players', value: '30' }
    ])
  })

  it('appends a missing key', () => {
    expect(withProperty([{ key: 'motd', value: 'hi' }], 'max-players', '5')).toEqual([
      { key: 'motd', value: 'hi' },
      { key: 'max-players', value: '5' }
    ])
  })
})

describe('countIssues', () => {
  it('counts warnings and errors since the last start', () => {
    const lines = [
      { text: 'old', level: 'error' as const },
      { text: '[Blockhost] Starting: java -jar server.jar', level: 'system' as const },
      { text: 'a', level: 'warn' as const },
      { text: 'b', level: 'warn' as const },
      { text: 'c', level: 'error' as const },
      { text: 'd', level: 'info' as const }
    ]
    expect(countIssues(lines)).toEqual({ warnings: 2, errors: 1 })
  })

  it('counts the whole log when there is no start line', () => {
    expect(countIssues([{ text: 'x', level: 'error' }])).toEqual({ warnings: 0, errors: 1 })
  })
})

describe('usage values', () => {
  const data: ChartPoint[] = [
    { at: 1, cpu: 10, mem: 50, tps: 20 },
    { at: 2, cpu: null, mem: null, tps: null }
  ]

  it('picks one metric', () => {
    expect(usageValues(data, 'cpu')).toEqual([10, null])
    expect(usageValues(data, 'ram')).toEqual([50, null])
    expect(usageValues(data, 'tps')).toEqual([20, null])
  })

  it('scales CPU and RAM to 100 and TPS to 20', () => {
    expect(usageMax('cpu')).toBe(100)
    expect(usageMax('ram')).toBe(100)
    expect(usageMax('tps')).toBe(20)
  })

  it('formats the tooltip per metric', () => {
    expect(usageTooltip('cpu', 56.4, 2048)).toEqual({ title: 'CPU usage', value: '56%' })
    expect(usageTooltip('ram', 52.1, 2048)).toEqual({
      title: 'Memory usage',
      value: '52%',
      detail: '1067 MB / 2048 MB'
    })
    expect(usageTooltip('tps', 19.84, 2048)).toEqual({
      title: 'Ticks per second',
      value: '19.8 TPS'
    })
    expect(usageTooltip('cpu', null, 2048)).toEqual({ title: 'CPU usage', value: '—' })
  })
})

describe('chartSegments', () => {
  it('maps values into the box and splits at gaps', () => {
    const box = { width: 300, top: 0, bottom: 100 }
    expect(chartSegments([0, 50, null, 100], 100, box)).toEqual([
      [
        { x: 0, y: 100 },
        { x: 100, y: 50 }
      ],
      [{ x: 300, y: 0 }]
    ])
  })

  it('clamps values outside the range', () => {
    const box = { width: 100, top: 0, bottom: 100 }
    expect(chartSegments([150, -5], 100, box)).toEqual([
      [
        { x: 0, y: 0 },
        { x: 100, y: 100 }
      ]
    ])
  })
})

describe('smoothPath', () => {
  it('draws nothing for no points and a dot-line for one', () => {
    expect(smoothPath([])).toBe('')
    expect(smoothPath([{ x: 5, y: 5 }])).toBe('M5 5 L5 5')
  })

  it('starts at the first point and ends at the last with curves between', () => {
    const d = smoothPath([
      { x: 0, y: 10 },
      { x: 10, y: 0 },
      { x: 20, y: 10 }
    ])
    expect(d.startsWith('M0 10 C')).toBe(true)
    expect(d.endsWith(' 20 10')).toBe(true)
    expect(d.match(/C/g)).toHaveLength(2)
  })
})

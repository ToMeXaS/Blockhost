import { describe, expect, it } from 'vitest'
import type { ContentFit } from '../../../shared/types'
import { overallPercent, sortFits, versionChoices } from './versionChange'

describe('versionChoices', () => {
  const versions = [
    { id: '26.5-rc-1', stable: false },
    { id: '26.4', stable: true }
  ]

  it('hides pre-releases unless asked, and ends with a refresh of the current version', () => {
    const options = { versions, refresh: { build: '12' } }
    expect(versionChoices(options, '26.3', false)).toEqual([
      { value: '26.4', label: '26.4' },
      { value: '26.3', label: '26.3, build 12' }
    ])
    expect(versionChoices(options, '26.3', true)[0]).toEqual({
      value: '26.5-rc-1',
      label: '26.5-rc-1 (pre-release)'
    })
  })

  it('names a refresh without a known build', () => {
    expect(versionChoices({ versions: [], refresh: {} }, '26.3', false)).toEqual([
      { value: '26.3', label: '26.3, newest build' }
    ])
    expect(versionChoices({ versions: [], refresh: null }, '26.3', false)).toEqual([])
  })
})

describe('sortFits', () => {
  it('puts what needs attention first, then sorts by name', () => {
    const f = (title: string, fit: ContentFit['fit']): ContentFit => ({
      fileName: `${title}.jar`,
      title,
      fit
    })
    expect(
      sortFits([
        f('d', 'ready'),
        f('c', 'unknown'),
        f('b', 'none'),
        f('a', 'update'),
        f('A2', 'none')
      ]).map((x) => x.title)
    ).toEqual(['A2', 'b', 'c', 'a', 'd'])
  })
})

describe('overallPercent', () => {
  it('moves forward through the steps', () => {
    expect(overallPercent('java')).toBe(0)
    expect(overallPercent('download', 50)).toBeGreaterThan(overallPercent('java', 100) - 1)
    expect(overallPercent('backup', 50)).toBeGreaterThan(overallPercent('download', 100) - 1)
    expect(overallPercent('plugins')).toBeGreaterThan(overallPercent('files'))
    expect(overallPercent('plugins', 100)).toBe(100)
  })
})

import { describe, expect, it } from 'vitest'
import { closeTab, cycleTab, openTab, parseTabs, pruneTabs } from './tabs'

describe('openTab', () => {
  it('appends a new id and keeps an existing one in place', () => {
    expect(openTab(['a'], 'b')).toEqual(['a', 'b'])
    const tabs = ['a', 'b']
    expect(openTab(tabs, 'a')).toBe(tabs)
  })
})

describe('closeTab', () => {
  it('leaves the active tab alone when closing another', () => {
    expect(closeTab(['a', 'b', 'c'], 'a', 'b')).toEqual({ tabs: ['b', 'c'], next: undefined })
  })

  it('moves to the right neighbour, else the left, else nothing', () => {
    expect(closeTab(['a', 'b', 'c'], 'b', 'b')).toEqual({ tabs: ['a', 'c'], next: 'c' })
    expect(closeTab(['a', 'b', 'c'], 'c', 'c')).toEqual({ tabs: ['a', 'b'], next: 'b' })
    expect(closeTab(['a'], 'a', 'a')).toEqual({ tabs: [], next: null })
  })

  it('ignores ids that are not open', () => {
    const tabs = ['a']
    expect(closeTab(tabs, 'z', 'a')).toEqual({ tabs, next: undefined })
  })
})

describe('pruneTabs', () => {
  it('drops servers that no longer exist and keeps order', () => {
    expect(pruneTabs(['a', 'gone', 'b'], ['b', 'a'])).toEqual(['a', 'b'])
  })
})

describe('cycleTab', () => {
  it('wraps forwards and backwards', () => {
    expect(cycleTab(['a', 'b', 'c'], 'c', 1)).toBe('a')
    expect(cycleTab(['a', 'b', 'c'], 'a', -1)).toBe('c')
    expect(cycleTab(['a', 'b', 'c'], 'a', 1)).toBe('b')
  })

  it('starts at an end when no tab is active, and is null without tabs', () => {
    expect(cycleTab(['a', 'b'], null, 1)).toBe('a')
    expect(cycleTab(['a', 'b'], null, -1)).toBe('b')
    expect(cycleTab([], null, 1)).toBeNull()
  })
})

describe('parseTabs', () => {
  it('reads a stored list of ids, dropping junk and duplicates', () => {
    expect(parseTabs('["a","b","a",3,null]')).toEqual(['a', 'b'])
  })

  it('is empty for missing or malformed storage', () => {
    for (const raw of [null, '', '{', '{"a":1}', '42']) expect(parseTabs(raw)).toEqual([])
  })
})

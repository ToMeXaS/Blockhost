import { describe, expect, it } from 'vitest'
import { cycleServer, landingServer, serverAfterRemoval } from './serverNav'

describe('landingServer', () => {
  it('opens the last used server while it still exists', () => {
    expect(landingServer(['a', 'b', 'c'], 'b')).toBe('b')
  })

  it('falls back to the first server, and to null without servers', () => {
    expect(landingServer(['a', 'b'], 'gone')).toBe('a')
    expect(landingServer(['a', 'b'], null)).toBe('a')
    expect(landingServer([], 'a')).toBeNull()
  })
})

describe('cycleServer', () => {
  it('steps forward and back, wrapping around', () => {
    expect(cycleServer(['a', 'b', 'c'], 'b', 1)).toBe('c')
    expect(cycleServer(['a', 'b', 'c'], 'c', 1)).toBe('a')
    expect(cycleServer(['a', 'b', 'c'], 'a', -1)).toBe('c')
  })

  it('starts at an end when no server is open, and is null without servers', () => {
    expect(cycleServer(['a', 'b', 'c'], null, 1)).toBe('a')
    expect(cycleServer(['a', 'b', 'c'], null, -1)).toBe('c')
    expect(cycleServer([], null, 1)).toBeNull()
  })
})

describe('serverAfterRemoval', () => {
  it('opens the next server in the list, else the previous one', () => {
    expect(serverAfterRemoval(['a', 'b', 'c'], ['a', 'c'], 'b')).toBe('c')
    expect(serverAfterRemoval(['a', 'b', 'c'], ['a', 'b'], 'c')).toBe('b')
  })

  it('skips neighbours that were removed too', () => {
    expect(serverAfterRemoval(['a', 'b', 'c', 'd'], ['a', 'd'], 'b')).toBe('d')
    expect(serverAfterRemoval(['a', 'b', 'c'], ['a'], 'b')).toBe('a')
  })

  it('falls back to the first remaining server, and to null when none are left', () => {
    expect(serverAfterRemoval(['x'], ['new'], 'x')).toBe('new')
    expect(serverAfterRemoval(['a'], [], 'a')).toBeNull()
  })
})

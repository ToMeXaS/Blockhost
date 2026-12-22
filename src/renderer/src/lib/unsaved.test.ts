import { describe, expect, it } from 'vitest'
import { leavesPage, UnsavedStore } from './unsaved'

describe('UnsavedStore', () => {
  it('adds up the changes of every open editor', () => {
    const store = new UnsavedStore()
    store.set('motd', 1)
    store.set('settings', 2)
    expect(store.total()).toBe(3)
  })

  it('replaces an editor’s earlier count', () => {
    const store = new UnsavedStore()
    store.set('motd', 5)
    store.set('motd', 0)
    expect(store.total()).toBe(0)
  })

  it('forgets an editor that closes', () => {
    const store = new UnsavedStore()
    store.set('motd', 1)
    store.set('settings', 2)
    store.remove('settings')
    expect(store.total()).toBe(1)
  })
})

describe('leavesPage', () => {
  const settings = { name: 'server', id: 'a', section: 'settings' }

  it('is false when the same section of the same server stays open', () => {
    expect(leavesPage(settings, { ...settings })).toBe(false)
  })

  it('is true for another section, another server or another page', () => {
    expect(leavesPage(settings, { ...settings, section: 'console' })).toBe(true)
    expect(leavesPage(settings, { ...settings, id: 'b' })).toBe(true)
    expect(leavesPage(settings, { name: 'new' })).toBe(true)
  })
})

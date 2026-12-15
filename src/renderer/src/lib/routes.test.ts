import { describe, expect, it } from 'vitest'
import { resolveSection, sectionsFor, sidebarSectionsFor, tabSectionsFor } from './routes'

describe('sectionsFor', () => {
  it('hides the content section for Vanilla', () => {
    expect(sectionsFor('vanilla').map((s) => s.id)).toEqual([
      'overview',
      'console',
      'properties',
      'appearance',
      'backups',
      'connect',
      'settings'
    ])
  })

  it('labels the content section Plugins for Paper and Mods for Fabric', () => {
    expect(sectionsFor('paper').find((s) => s.id === 'content')?.label).toBe('Plugins')
    expect(sectionsFor('fabric').find((s) => s.id === 'content')?.label).toBe('Mods')
  })

  it('keeps the sidebar order', () => {
    expect(sectionsFor('neoforge').map((s) => s.label)).toEqual([
      'Dashboard',
      'Console',
      'Mods',
      'Config',
      'Appearance',
      'Backups',
      'Connect',
      'Settings'
    ])
  })
})

describe('resolveSection', () => {
  it('defaults to overview', () => {
    expect(resolveSection('paper')).toBe('overview')
  })

  it('keeps a remembered section the server has', () => {
    expect(resolveSection('paper', 'content')).toBe('content')
    expect(resolveSection('vanilla', 'console')).toBe('console')
  })

  it('falls back to overview when the server has no such section', () => {
    expect(resolveSection('vanilla', 'content')).toBe('overview')
  })
})

describe('section placement', () => {
  it('puts the primary views in the tab bar, in sidebar order', () => {
    expect(tabSectionsFor('paper').map((s) => s.label)).toEqual([
      'Dashboard',
      'Console',
      'Plugins',
      'Config',
      'Appearance'
    ])
    expect(tabSectionsFor('paper').at(-1)).toEqual({ id: 'appearance', label: 'Appearance' })
    expect(tabSectionsFor('vanilla').map((s) => s.id)).toEqual([
      'overview',
      'console',
      'properties',
      'appearance'
    ])
  })

  it('puts the rest in the sidebar', () => {
    expect(sidebarSectionsFor('fabric').map((s) => s.label)).toEqual([
      'Backups',
      'Connect',
      'Settings'
    ])
  })
})

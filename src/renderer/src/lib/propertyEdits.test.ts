import { describe, expect, it } from 'vitest'
import { applyPropertyEdits, editProperty, type PropertyEdits } from './propertyEdits'

const saved = [
  { key: 'pvp', value: 'true' },
  { key: 'motd', value: 'Hi' },
  { key: 'custom', value: '1' }
]
const none: PropertyEdits = new Map()

describe('editProperty', () => {
  it('keeps a change, and drops it once the value is back to what is saved', () => {
    const edits = editProperty(none, saved, 'pvp', 'false')
    expect([...edits]).toEqual([['pvp', 'false']])
    expect(editProperty(edits, saved, 'pvp', 'true').size).toBe(0)
    expect(none.size).toBe(0)
  })

  it("treats a known setting that isn't in the file yet as having its default", () => {
    const edits = editProperty(none, saved, 'max-players', '30')
    expect(edits.get('max-players')).toBe('30')
    expect(editProperty(edits, saved, 'max-players', '20').size).toBe(0)
  })

  it('removes a saved key, and forgets a new one', () => {
    expect([...editProperty(none, saved, 'custom', null)]).toEqual([['custom', null]])
    const added = editProperty(none, saved, 'brand-new', '')
    expect([...added]).toEqual([['brand-new', '']])
    expect(editProperty(added, saved, 'brand-new', null).size).toBe(0)
  })
})

describe('applyPropertyEdits', () => {
  it('changes, removes and adds keys without moving the others', () => {
    const edits: PropertyEdits = new Map([
      ['pvp', 'false'],
      ['custom', null],
      ['new', 'x']
    ])
    expect(applyPropertyEdits(saved, edits)).toEqual([
      { key: 'pvp', value: 'false' },
      { key: 'motd', value: 'Hi' },
      { key: 'new', value: 'x' }
    ])
  })

  it('keeps what changed in the file since it was read', () => {
    const fresh = [...saved.slice(0, 1), { key: 'motd', value: 'Changed elsewhere' }]
    expect(applyPropertyEdits(fresh, new Map([['pvp', 'false']]))).toEqual([
      { key: 'pvp', value: 'false' },
      { key: 'motd', value: 'Changed elsewhere' }
    ])
  })
})

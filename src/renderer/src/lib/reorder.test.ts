import { describe, expect, it } from 'vitest'
import { dropIndex, moveItem } from './reorder'

describe('moveItem', () => {
  it('moves an item forwards and backwards', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c'])
  })

  it('returns an unchanged copy for same or out-of-range indexes', () => {
    const list = ['a', 'b']
    expect(moveItem(list, 1, 1)).toEqual(['a', 'b'])
    expect(moveItem(list, 1, 1)).not.toBe(list)
    expect(moveItem(list, -1, 0)).toEqual(['a', 'b'])
    expect(moveItem(list, 0, 2)).toEqual(['a', 'b'])
  })
})

describe('dropIndex', () => {
  it('maps a drop above or below a card to the final index of the dragged item', () => {
    // dragging index 0 of 4
    expect(dropIndex(0, 2, 'before')).toBe(1)
    expect(dropIndex(0, 2, 'after')).toBe(2)
    expect(dropIndex(0, 3, 'after')).toBe(3)
    // dragging index 3 of 4
    expect(dropIndex(3, 0, 'before')).toBe(0)
    expect(dropIndex(3, 0, 'after')).toBe(1)
    // dropping on itself is a no-op
    expect(dropIndex(2, 2, 'before')).toBe(2)
    expect(dropIndex(2, 2, 'after')).toBe(2)
    // adjacent drops that do not move
    expect(dropIndex(1, 0, 'after')).toBe(1)
    expect(dropIndex(1, 2, 'before')).toBe(1)
  })
})

import { describe, expect, it } from 'vitest'
import { clampIndex, edgeIndex, moveIndex, typeAheadIndex } from './listbox'

const none = [false, false, false, false, false]

describe('moveIndex', () => {
  it('moves by the step and stops at the ends', () => {
    expect(moveIndex(none, 1, 1)).toBe(2)
    expect(moveIndex(none, 1, -1)).toBe(0)
    expect(moveIndex(none, 4, 1)).toBe(4)
    expect(moveIndex(none, 0, -1)).toBe(0)
    expect(moveIndex(none, 2, 10)).toBe(4)
    expect(moveIndex(none, 2, -10)).toBe(0)
  })

  it('skips disabled options in the direction of travel', () => {
    const disabled = [false, true, true, false, false]
    expect(moveIndex(disabled, 0, 1)).toBe(3)
    expect(moveIndex(disabled, 3, -1)).toBe(0)
  })

  it('falls back to the nearest enabled option behind when the end is disabled', () => {
    const disabled = [false, false, true, true]
    expect(moveIndex(disabled, 1, 1)).toBe(1)
    expect(moveIndex(disabled, 0, 10)).toBe(1)
  })

  it('stays put when nothing is enabled', () => {
    expect(moveIndex([true, true], 0, 1)).toBe(0)
    expect(moveIndex([], -1, 1)).toBe(-1)
  })

  it('starts from the first or last enabled option when nothing is active', () => {
    const disabled = [true, false, false, true]
    expect(moveIndex(disabled, -1, 1)).toBe(1)
    expect(moveIndex(disabled, -1, -1)).toBe(2)
  })
})

describe('edgeIndex', () => {
  it('finds the first and last enabled options', () => {
    const disabled = [true, false, false, true]
    expect(edgeIndex(disabled, 'first')).toBe(1)
    expect(edgeIndex(disabled, 'last')).toBe(2)
    expect(edgeIndex([true], 'first')).toBe(-1)
  })
})

describe('typeAheadIndex', () => {
  const labels = ['Apple', 'Banana', 'blueberry', 'Cherry', 'Bread']
  const enabled = labels.map(() => false)

  it('matches the start of a label, case-insensitively, after the active option', () => {
    expect(typeAheadIndex(labels, enabled, 'b', 0)).toBe(1)
    expect(typeAheadIndex(labels, enabled, 'ch', 0)).toBe(3)
  })

  it('cycles through options sharing a first letter when one letter is repeated', () => {
    expect(typeAheadIndex(labels, enabled, 'b', 1)).toBe(2)
    expect(typeAheadIndex(labels, enabled, 'bb', 2)).toBe(4)
    expect(typeAheadIndex(labels, enabled, 'b', 4)).toBe(1)
  })

  it('keeps the active option while a longer prefix still matches it', () => {
    expect(typeAheadIndex(labels, enabled, 'bl', 2)).toBe(2)
    expect(typeAheadIndex(labels, enabled, 'br', 1)).toBe(4)
  })

  it('skips disabled options and returns -1 without a match', () => {
    const disabled = [false, true, false, false, false]
    expect(typeAheadIndex(labels, disabled, 'b', 0)).toBe(2)
    expect(typeAheadIndex(labels, enabled, 'z', 0)).toBe(-1)
    expect(typeAheadIndex(labels, enabled, '', 0)).toBe(-1)
  })
})

describe('clampIndex', () => {
  it('keeps an enabled index that is still in range', () => {
    expect(clampIndex([false, false, false], 1)).toBe(1)
  })

  it('moves to the last enabled option when the list got shorter', () => {
    expect(clampIndex([false, false, true], 5)).toBe(1)
  })

  it('moves off an option that became disabled, forwards first', () => {
    expect(clampIndex([false, true, false], 1)).toBe(2)
    expect(clampIndex([false, false, true], 2)).toBe(1)
  })

  it('starts at the first enabled option when nothing was active, or gives -1', () => {
    expect(clampIndex([true, false], -1)).toBe(1)
    expect(clampIndex([], 0)).toBe(-1)
    expect(clampIndex([true], 0)).toBe(-1)
  })
})

import { describe, expect, it } from 'vitest'
import { addToHistory, HISTORY_MAX } from './sqlHistory'

describe('addToHistory', () => {
  it('puts the newest statement first', () => {
    expect(addToHistory(['SELECT 1'], 'SELECT 2')).toEqual(['SELECT 2', 'SELECT 1'])
  })

  it('moves a re-run statement to the top instead of duplicating it', () => {
    expect(addToHistory(['SELECT 2', 'SELECT 1'], 'SELECT 1')).toEqual(['SELECT 1', 'SELECT 2'])
  })

  it(`keeps at most ${HISTORY_MAX} entries, dropping the oldest`, () => {
    const full = Array.from({ length: HISTORY_MAX }, (_, i) => `SELECT ${i}`)
    const next = addToHistory(full, 'SELECT new')
    expect(next).toHaveLength(HISTORY_MAX)
    expect(next[0]).toBe('SELECT new')
    expect(next).not.toContain(`SELECT ${HISTORY_MAX - 1}`)
  })

  it('does not change the list it was given', () => {
    const list = ['SELECT 1']
    addToHistory(list, 'SELECT 2')
    expect(list).toEqual(['SELECT 1'])
  })
})

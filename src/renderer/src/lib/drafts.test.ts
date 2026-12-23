import { describe, expect, it } from 'vitest'
import { draftText, summarizeDrafts } from './drafts'

describe('summarizeDrafts', () => {
  it('adds up the changes and keeps the first reason saving is blocked', () => {
    expect(summarizeDrafts([])).toEqual({ count: 0, blocked: undefined, restart: false })
    expect(
      summarizeDrafts([
        { count: 2, restart: true },
        { count: 0, blocked: 'ignored, nothing changed' },
        { count: 1, blocked: 'Give the server a name.' },
        { count: 1, blocked: 'second' }
      ])
    ).toEqual({ count: 4, blocked: 'Give the server a name.', restart: true })
  })

  it('only counts a restart when something that needs one changed', () => {
    expect(summarizeDrafts([{ count: 0, restart: true }, { count: 1 }]).restart).toBe(false)
  })
})

describe('draftText', () => {
  it('says how many changes there are and when they apply', () => {
    expect(draftText({ count: 1, restart: false }, true)).toBe('1 unsaved change')
    expect(draftText({ count: 3, restart: true }, false)).toBe('3 unsaved changes')
    expect(draftText({ count: 3, restart: true }, true)).toBe(
      '3 unsaved changes. They apply after a restart.'
    )
    expect(draftText({ count: 1, blocked: 'No name.', restart: true }, true)).toBe('No name.')
  })
})

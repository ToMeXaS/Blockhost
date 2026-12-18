import { describe, expect, it } from 'vitest'
import {
  cellMenuItems,
  editorKind,
  editorRows,
  editorSeed,
  isUnchangedText,
  nextEditableColumn,
  shouldStage
} from './cellEdit'

describe('editorKind', () => {
  it('edits short single-line values and NULL in place', () => {
    expect(editorKind({ v: 'Steve' })).toBe('inline')
    expect(editorKind({ v: '' })).toBe('inline')
    expect(editorKind({ v: null })).toBe('inline')
  })

  it('uses the expanded editor for values longer than a cell shows', () => {
    expect(editorKind({ v: 'x'.repeat(40) })).toBe('inline')
    expect(editorKind({ v: 'x'.repeat(41) })).toBe('expanded')
  })

  it('uses the expanded editor for cut-off or multi-line values', () => {
    expect(editorKind({ v: 'abc', truncated: true })).toBe('expanded')
    expect(editorKind({ v: 'a\nb' })).toBe('expanded')
    expect(editorKind({ v: 'a\r\nb' })).toBe('expanded')
    expect(editorKind({ v: 'a\rb' })).toBe('expanded')
  })
})

describe('editorRows', () => {
  it('clamps the line count between 3 and 12', () => {
    expect(editorRows('')).toBe(3)
    expect(editorRows('one')).toBe(3)
    expect(editorRows('1\n2\n3\n4\n5')).toBe(5)
    expect(editorRows('x\n'.repeat(40))).toBe(12)
  })

  it('counts CRLF and lone CR line breaks', () => {
    expect(editorRows('1\r\n2\r\n3\r4')).toBe(4)
  })
})

describe('isUnchangedText', () => {
  it('treats the textarea-normalised initial value as unchanged', () => {
    expect(isUnchangedText('a\nb\nc', 'a\r\nb\rc')).toBe(true)
    expect(isUnchangedText('same', 'same')).toBe(true)
  })

  it('detects real edits', () => {
    expect(isUnchangedText('a\nb!', 'a\r\nb')).toBe(false)
    expect(isUnchangedText('', 'x')).toBe(false)
  })

  it('never treats text typed over NULL (or an unset draft column) as unchanged', () => {
    expect(isUnchangedText('', null)).toBe(false)
    expect(isUnchangedText('x', null)).toBe(false)
  })
})

describe('cellMenuItems', () => {
  const cell = {
    editable: true,
    nullable: true,
    binary: false,
    isNull: false,
    rowAction: 'delete' as const
  }

  it('lists edit, set NULL, copy, then the row action', () => {
    expect(cellMenuItems(cell)).toEqual(['edit', 'null', 'copy', 'divider', 'delete'])
  })

  it('leaves out Set to NULL for NOT NULL columns', () => {
    expect(cellMenuItems({ ...cell, nullable: false })).toEqual([
      'edit',
      'copy',
      'divider',
      'delete'
    ])
  })

  it('has no Copy for NULL or binary values', () => {
    expect(cellMenuItems({ ...cell, isNull: true })).toEqual(['edit', 'null', 'divider', 'delete'])
    expect(cellMenuItems({ ...cell, editable: false, binary: true })).toEqual(['delete'])
  })

  it('offers Keep row on a row marked for deletion, whose cells are not editable', () => {
    expect(cellMenuItems({ ...cell, editable: false, rowAction: 'keep' })).toEqual([
      'copy',
      'divider',
      'keep'
    ])
  })

  it('offers Remove new row on drafts', () => {
    expect(cellMenuItems({ ...cell, isNull: true, rowAction: 'remove' })).toEqual([
      'edit',
      'null',
      'divider',
      'remove'
    ])
  })

  it('has only Copy on a read-only table, and nothing for a NULL there', () => {
    expect(cellMenuItems({ ...cell, editable: false, rowAction: null })).toEqual(['copy'])
    expect(cellMenuItems({ ...cell, editable: false, isNull: true, rowAction: null })).toEqual([])
  })
})

describe('nextEditableColumn', () => {
  const editable = (cols: number[]) => (j: number) => cols.includes(j)

  it('finds the next editable column either way', () => {
    expect(nextEditableColumn(0, 1, 5, editable([2, 4]))).toBe(2)
    expect(nextEditableColumn(2, 1, 5, editable([2, 4]))).toBe(4)
    expect(nextEditableColumn(4, -1, 5, editable([0, 2, 4]))).toBe(2)
  })

  it('gives null at the ends of the row', () => {
    expect(nextEditableColumn(4, 1, 5, editable([0, 4]))).toBeNull()
    expect(nextEditableColumn(0, -1, 5, editable([0, 4]))).toBeNull()
    expect(nextEditableColumn(1, 1, 5, editable([]))).toBeNull()
  })
})

describe('shouldStage', () => {
  it('stages nothing when NULL (or an unset draft column) was left untouched', () => {
    for (const how of ['enter', 'blur', 'tab'] as const)
      expect(shouldStage({ text: '', start: null, typed: false, how })).toBe(false)
  })

  it("stages '' over NULL once the user typed, even if they cleared it again", () => {
    expect(shouldStage({ text: '', start: null, typed: true, how: 'blur' })).toBe(true)
    expect(shouldStage({ text: 'x', start: null, typed: true, how: 'tab' })).toBe(true)
  })

  it('stages nothing for an unchanged value, and a changed one otherwise', () => {
    expect(shouldStage({ text: 'Steve', start: 'Steve', typed: true, how: 'enter' })).toBe(false)
    expect(shouldStage({ text: 'Alex', start: 'Steve', typed: true, how: 'blur' })).toBe(true)
  })

  it('stages nothing when a cut-off CRLF value is applied without typing', () => {
    const start = 'line 1\r\nline 2'
    const shown = editorSeed(start)
    expect(shown).toBe('line 1\nline 2')
    expect(shouldStage({ text: shown, start, typed: false, how: 'enter' })).toBe(false)
  })

  it('stages nothing when the only difference is the textarea normalising line breaks', () => {
    expect(
      shouldStage({ text: 'line 1\nline 2', start: 'line 1\r\nline 2', typed: true, how: 'enter' })
    ).toBe(false)
  })
})

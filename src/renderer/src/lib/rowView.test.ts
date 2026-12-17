import { describe, expect, it } from 'vitest'
import { columnsToFetch, editorRows, isUnchangedText, prettyJson } from './rowView'

describe('prettyJson', () => {
  it('pretty-prints JSON objects and arrays', () => {
    expect(prettyJson('{"a":1,"b":[2]}')).toBe('{\n  "a": 1,\n  "b": [\n    2\n  ]\n}')
    expect(prettyJson('[1,2]')).toBe('[\n  1,\n  2\n]')
  })

  it('returns null for scalars, null and non-JSON', () => {
    expect(prettyJson('42')).toBeNull()
    expect(prettyJson('"text"')).toBeNull()
    expect(prettyJson('null')).toBeNull()
    expect(prettyJson('true')).toBeNull()
    expect(prettyJson('Steve')).toBeNull()
    expect(prettyJson('{broken')).toBeNull()
    expect(prettyJson('')).toBeNull()
  })
})

describe('columnsToFetch', () => {
  const columns = [{ binary: false }, { binary: false }, { binary: true }, { binary: false }]

  it('lists truncated, non-binary columns in column order', () => {
    const cells = [
      { v: 'a', truncated: true as const },
      { v: 'b' },
      { v: '(binary, 9000 bytes)', truncated: true as const },
      { v: 'd', truncated: true as const }
    ]
    expect(columnsToFetch(columns, cells)).toEqual([0, 3])
  })

  it('is empty when nothing is cut off', () => {
    expect(columnsToFetch(columns, [{ v: 'a' }, { v: null }, { v: 'x' }, { v: 'd' }])).toEqual([])
  })
})

describe('editorRows', () => {
  it('clamps the line count between 1 and 12', () => {
    expect(editorRows('')).toBe(1)
    expect(editorRows('one')).toBe(1)
    expect(editorRows('1\n2')).toBe(2)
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

import { describe, expect, it } from 'vitest'
import { insertAt, joinMotd, parseMotd, splitMotd, visibleLength } from './motd'

const base = { color: '#AAAAAA', bold: false, italic: false, underline: false, strike: false }

describe('parseMotd', () => {
  it('applies colors and formats', () => {
    expect(parseMotd('§aHi §lthere')).toEqual([
      { ...base, text: 'Hi ', color: '#55FF55' },
      { ...base, text: 'there', color: '#55FF55', bold: true }
    ])
  })
  it('color resets formats, r resets all', () => {
    expect(parseMotd('§lA§cB')[1]).toMatchObject({ text: 'B', bold: false, color: '#FF5555' })
    expect(parseMotd('§lA§rB')[1]).toMatchObject({ text: 'B', bold: false, color: '#AAAAAA' })
  })
  it('handles plain, unknown, trailing and obfuscated', () => {
    expect(parseMotd('plain')).toEqual([{ ...base, text: 'plain' }])
    expect(parseMotd('§zX§')).toEqual([{ ...base, text: '§zX§' }])
    expect(parseMotd('§kSecret')[0].text).toBe('Secret')
  })
})

describe('helpers', () => {
  it('visibleLength ignores codes', () => {
    expect(visibleLength('§a§lHello')).toBe(5)
  })
  it('splits and joins', () => {
    expect(splitMotd('one\ntwo')).toEqual(['one', 'two'])
    expect(splitMotd('one')).toEqual(['one', ''])
    expect(splitMotd('a\nb\nc')).toEqual(['a', 'b c'])
    expect(joinMotd('one', '')).toBe('one')
    expect(joinMotd('one', 'two')).toBe('one\ntwo')
  })
  it('insertAt', () => {
    expect(insertAt('Hello', 0, 0, 'a')).toEqual({ value: '§aHello', caret: 2 })
    expect(insertAt('Hello', 1, 3, 'l')).toEqual({ value: 'H§llo', caret: 3 })
  })
})

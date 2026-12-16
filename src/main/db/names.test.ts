import { describe, expect, it } from 'vitest'
import { databaseName, IDENT_RE, newPassword, quoteIdent, serverSlug, userName } from './names'

describe('names', () => {
  it('slugs server names', () => {
    expect(serverSlug('My Survival (2026)')).toBe('my_survival_2026')
    expect(serverSlug('!!!')).toBe('server')
    expect(serverSlug('a'.repeat(40))).toHaveLength(20)
  })

  it('builds database names', () => {
    expect(databaseName('Survival', 'LuckPerms')).toBe('survival_luckperms')
    expect(databaseName('x', 'y'.repeat(100)).length).toBeLessThanOrEqual(64)
  })

  it('derives short stable user names', () => {
    const long = 'a'.repeat(40)
    expect(userName(long)).toHaveLength(32)
    expect(userName(long)).toBe(userName(long))
    expect(userName('short_db')).toBe('short_db')
  })

  it('quotes only safe identifiers', () => {
    expect(quoteIdent('a_b1')).toBe('`a_b1`')
    expect(() => quoteIdent('a-b')).toThrow(/Invalid database identifier/)
    expect(IDENT_RE.test('a`b')).toBe(false)
  })

  it('generates passwords', () => {
    const p = newPassword()
    expect(p).toMatch(/^[A-Za-z0-9]{32}$/)
    expect(newPassword()).not.toBe(p)
  })
})

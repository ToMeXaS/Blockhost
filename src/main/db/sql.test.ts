import { describe, expect, it } from 'vitest'
import {
  createStatements,
  displayCell,
  dropStatements,
  passwordStatements,
  recreateStatements
} from './sql'

describe('statement builders', () => {
  it('builds create statements with parameterised accounts', () => {
    expect(createStatements('srv_main', 'srv_main', 'pw')).toEqual([
      {
        sql: 'CREATE DATABASE `srv_main` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
        params: []
      },
      { sql: "CREATE USER ?@'localhost' IDENTIFIED BY ?", params: ['srv_main', 'pw'] },
      { sql: "CREATE USER ?@'127.0.0.1' IDENTIFIED BY ?", params: ['srv_main', 'pw'] },
      {
        sql: "GRANT ALL PRIVILEGES ON `srv_main`.* TO ?@'localhost', ?@'127.0.0.1'",
        params: ['srv_main', 'srv_main']
      }
    ])
  })

  it('builds recreate statements that keep the account', () => {
    expect(recreateStatements('d', 'u', 'pw', 'latin1', 'latin1_swedish_ci')).toEqual([
      { sql: 'DROP DATABASE IF EXISTS `d`', params: [] },
      { sql: 'CREATE DATABASE `d` CHARACTER SET latin1 COLLATE latin1_swedish_ci', params: [] },
      { sql: "CREATE USER IF NOT EXISTS ?@'localhost' IDENTIFIED BY ?", params: ['u', 'pw'] },
      { sql: "CREATE USER IF NOT EXISTS ?@'127.0.0.1' IDENTIFIED BY ?", params: ['u', 'pw'] },
      {
        sql: "GRANT ALL PRIVILEGES ON `d`.* TO ?@'localhost', ?@'127.0.0.1'",
        params: ['u', 'u']
      }
    ])
  })

  it('falls back to the default character set for odd names', () => {
    expect(recreateStatements('d', 'u', 'pw', "x' OR 1", null)[1]).toEqual({
      sql: 'CREATE DATABASE `d` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
      params: []
    })
  })

  it('builds drop and password statements', () => {
    expect(dropStatements('d', 'u')).toEqual([
      { sql: 'DROP DATABASE IF EXISTS `d`', params: [] },
      { sql: "DROP USER IF EXISTS ?@'localhost'", params: ['u'] },
      { sql: "DROP USER IF EXISTS ?@'127.0.0.1'", params: ['u'] }
    ])
    expect(passwordStatements('u', 'p')).toEqual([
      { sql: "ALTER USER ?@'localhost' IDENTIFIED BY ?", params: ['u', 'p'] },
      { sql: "ALTER USER ?@'127.0.0.1' IDENTIFIED BY ?", params: ['u', 'p'] }
    ])
  })

  it('rejects invalid database identifiers', () => {
    expect(() => createStatements('a`b', 'u', 'p')).toThrow()
    expect(() => dropStatements('A;drop', 'u')).toThrow()
  })
})

describe('displayCell', () => {
  it('formats values', () => {
    expect(displayCell(null)).toBeNull()
    expect(displayCell(Buffer.from([1, 2, 3]))).toBe('(binary, 3 bytes)')
    expect(displayCell(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z')
    expect(displayCell('x'.repeat(201))).toBe(`${'x'.repeat(200)}…`)
    expect(displayCell('x'.repeat(200))).toBe('x'.repeat(200))
    expect(displayCell(42)).toBe('42')
    expect(displayCell({ a: 1 })).toBe('{"a":1}')
    expect(displayCell([1, 2])).toBe('[1,2]')
    expect(displayCell('\u{1F600}'.repeat(201))).toBe(`${'\u{1F600}'.repeat(200)}…`)
    expect(displayCell('12345678901234567890')).toBe('12345678901234567890')
  })
})

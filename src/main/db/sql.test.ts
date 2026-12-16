import { describe, expect, it } from 'vitest'
import { createStatements, dropStatements, passwordStatements, recreateStatements } from './sql'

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

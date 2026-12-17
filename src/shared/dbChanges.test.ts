import { describe, expect, it } from 'vitest'
import {
  buildChanges,
  classifySql,
  escapeLike,
  previewSql,
  quoteName,
  refusedReason,
  stripTrailingSemicolons
} from './dbChanges'

describe('quoteName', () => {
  it('backtick-quotes and doubles inner backticks', () => {
    expect(quoteName('users')).toBe('`users`')
    expect(quoteName('we`ird?')).toBe('`we``ird?`')
  })
})

describe('buildChanges', () => {
  it('builds update, insert and delete in order with placeholders', () => {
    const out = buildChanges('players', [
      { op: 'delete', key: { id: '3' } },
      { op: 'update', key: { id: '1' }, values: { name: 'Steve', note: null } },
      { op: 'insert', values: { id: '9', name: "O'Brien" } }
    ])
    expect(out).toEqual([
      { sql: 'DELETE FROM `players` WHERE `id` = ? LIMIT 1', params: ['3'], expectOne: true },
      {
        sql: 'UPDATE `players` SET `name` = ?, `note` = ? WHERE `id` = ? LIMIT 1',
        params: ['Steve', null, '1'],
        expectOne: true
      },
      {
        sql: 'INSERT INTO `players` (`id`, `name`) VALUES (?, ?)',
        params: ['9', "O'Brien"],
        expectOne: false
      }
    ])
  })

  it('handles composite keys and an insert with no values', () => {
    const out = buildChanges('t?', [
      { op: 'update', key: { a: '1', b: 'x' }, values: { c: '2' } },
      { op: 'insert', values: {} }
    ])
    expect(out[0].sql).toBe('UPDATE `t?` SET `c` = ? WHERE `a` = ? AND `b` = ? LIMIT 1')
    expect(out[0].params).toEqual(['2', '1', 'x'])
    expect(out[1]).toEqual({ sql: 'INSERT INTO `t?` () VALUES ()', params: [], expectOne: false })
  })

  it('rejects empty keys and updates without values', () => {
    expect(() => buildChanges('t', [{ op: 'delete', key: {} }])).toThrow()
    expect(() => buildChanges('t', [{ op: 'update', key: { id: '1' }, values: {} }])).toThrow()
  })
})

describe('previewSql', () => {
  it('inlines escaped literals for display', () => {
    const text = previewSql(
      buildChanges('t', [
        { op: 'update', key: { id: '1' }, values: { name: "it's \\ ok", note: null } }
      ])
    )
    expect(text).toBe(
      "UPDATE `t` SET `name` = 'it''s \\\\ ok', `note` = NULL WHERE `id` = '1' LIMIT 1;"
    )
  })

  it('leaves question marks inside identifiers alone', () => {
    const text = previewSql(buildChanges('t?', [{ op: 'delete', key: { 'a?': '5' } }]))
    expect(text).toBe("DELETE FROM `t?` WHERE `a?` = '5' LIMIT 1;")
  })
})

describe('classifySql', () => {
  it.each([
    'SELECT 1',
    '  select * from t',
    'SHOW TABLES',
    'describe t',
    'DESC t',
    'EXPLAIN SELECT 1',
    'WITH x AS (SELECT 1) SELECT * FROM x',
    '(SELECT 1)',
    '-- note\nSELECT 1',
    '# note\nSELECT 1',
    '/* note */ SELECT 1',
    '/*!99999 SELECT 1 */ SELECT 2'
  ])('%s is a read', (sql) => expect(classifySql(sql)).toBe('read'))

  it.each([
    'UPDATE t SET a = 1',
    'delete from t',
    'INSERT INTO t VALUES (1)',
    'DROP TABLE t',
    'ALTER TABLE t ADD c INT',
    'TRUNCATE t',
    '/*!50000 DROP TABLE t */',
    '/*M!999999 SELECT 1 */ DELETE FROM t',
    '/*!99999 SELECT 1 */ DELETE FROM t',
    '/*M!100000 SELECT 1 */ UPDATE t SET a=1',
    '/*!50000 /*!50000 DELETE FROM t */ ; -- ',
    'CALL p()',
    ''
  ])('%s is a write', (sql) => expect(classifySql(sql)).toBe('write'))
})

describe('refusedReason', () => {
  it.each([
    'DROP DATABASE x',
    'drop schema x',
    '/* c */ CREATE DATABASE y',
    'create  schema y',
    'DROP /*c*/ DATABASE x',
    '/*!DROP DATABASE x*/',
    '/*!50000 DROP DATABASE x */',
    '/*M!100100 DROP DATABASE x */',
    '/*M!999999 x */ DROP DATABASE x',
    '/*!99999 SELECT 1 */ DROP SCHEMA x',
    '/*!50000 /*!50000 DROP DATABASE x */ ; -- ',
    '/*M!100100 /*M!100100 DROP SCHEMA x */ ; -- ',
    '/*!50000 DROP DATABASE x',
    'CREATE OR REPLACE DATABASE x',
    'create or replace schema x',
    'DROP DATABASE IF EXISTS x',
    '-- note\nDROP\n\tDATABASE x',
    '# note\ndrop # more\n schema x'
  ])('refuses %s', (sql) =>
    expect(refusedReason(sql)).toBe('Use Delete on the database card instead.')
  )
  it('allows other statements', () => {
    expect(refusedReason('DROP TABLE t')).toBeNull()
    expect(refusedReason('SELECT 1')).toBeNull()
    expect(refusedReason('/* DROP DATABASE x */ SELECT 1')).toBeNull()
    expect(refusedReason('-- DROP DATABASE x\nSELECT 1')).toBeNull()
    expect(refusedReason('CREATE TABLE schema_x (a INT)')).toBeNull()
  })
})

describe('stripTrailingSemicolons / escapeLike', () => {
  it('strips trailing semicolons and whitespace', () => {
    expect(stripTrailingSemicolons('SELECT 1 ; ;\n')).toBe('SELECT 1')
    expect(stripTrailingSemicolons('  ;\t; ')).toBe('')
    expect(stripTrailingSemicolons('  SELECT 1')).toBe('SELECT 1')
  })
  it('stays fast on a long run of inner whitespace', () => {
    const sql = 'a' + ' '.repeat(99_998) + 'b'
    const started = performance.now()
    expect(stripTrailingSemicolons(sql)).toBe(sql)
    expect(performance.now() - started).toBeLessThan(200)
  })
  it('escapes LIKE wildcards', () => {
    expect(escapeLike('50%_a\\b')).toBe('50\\%\\_a\\\\b')
  })
})

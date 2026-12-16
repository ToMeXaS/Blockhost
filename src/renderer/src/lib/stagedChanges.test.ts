import { describe, expect, it } from 'vitest'
import type { DbRowsPage } from '../../../shared/types'
import {
  EMPTY_STAGED,
  addInsert,
  canEditRow,
  changeCount,
  draftPlaceholder,
  editCell,
  editInsert,
  removeInsert,
  rowKey,
  toChanges,
  toggleDelete
} from './stagedChanges'

const col = (name: string, key = false) => ({
  name,
  type: 'varchar(32)',
  nullable: true,
  default: null,
  extra: '',
  comment: '',
  key,
  binary: false
})
const page: DbRowsPage = {
  columns: [col('id', true), col('name'), col('note')],
  rows: [
    [{ v: '1' }, { v: 'Steve' }, { v: null }],
    [{ v: '2' }, { v: 'Alex' }, { v: 'x'.repeat(200), truncated: true }]
  ],
  keyColumns: ['id'],
  total: 2,
  offset: 0,
  limit: 50
}

describe('stagedChanges', () => {
  it('records an edit and drops it when the value returns to the original', () => {
    let s = editCell(EMPTY_STAGED, page, 0, 'name', 'Steven')
    expect(s.edits).toEqual({ 0: { name: 'Steven' } })
    expect(changeCount(s)).toBe(1)
    s = editCell(s, page, 0, 'name', 'Steve')
    expect(s.edits).toEqual({})
    expect(changeCount(s)).toBe(0)
  })

  it('treats NULL as a value', () => {
    const s = editCell(EMPTY_STAGED, page, 0, 'name', null)
    expect(toChanges(s, page)).toEqual([{ op: 'update', key: { id: '1' }, values: { name: null } }])
  })

  it('deletes win over edits and toggle back', () => {
    let s = editCell(EMPTY_STAGED, page, 1, 'name', 'Al')
    s = toggleDelete(s, page, 1)
    expect(changeCount(s)).toBe(1)
    expect(toChanges(s, page)).toEqual([{ op: 'delete', key: { id: '2' } }])
    s = toggleDelete(s, page, 1)
    expect(toChanges(s, page)).toEqual([{ op: 'update', key: { id: '2' }, values: { name: 'Al' } }])
  })

  it('orders deletes, then updates, then inserts', () => {
    let s = addInsert(EMPTY_STAGED)
    s = editInsert(s, 0, 'name', 'New')
    s = editCell(s, page, 0, 'note', 'hi')
    s = toggleDelete(s, page, 1)
    expect(toChanges(s, page)).toEqual([
      { op: 'delete', key: { id: '2' } },
      { op: 'update', key: { id: '1' }, values: { note: 'hi' } },
      { op: 'insert', values: { name: 'New' } }
    ])
    expect(changeCount(s)).toBe(3)
    expect(changeCount(removeInsert(s, 0))).toBe(2)
  })

  it('keys rows and refuses rows with a truncated key or a read-only page', () => {
    expect(rowKey(page, 1)).toEqual({ id: '2' })
    expect(canEditRow(page, 1)).toBe(true)
    const p2 = { ...page, rows: [[{ v: 'x', truncated: true as const }, { v: 'a' }, { v: null }]] }
    expect(canEditRow(p2, 0)).toBe(false)
    expect(canEditRow({ ...page, keyColumns: null }, 0)).toBe(false)
  })

  it('ignores edits and deletes on a read-only page', () => {
    const readOnly = { ...page, keyColumns: null }
    expect(editCell(EMPTY_STAGED, readOnly, 0, 'name', 'Al')).toEqual(EMPTY_STAGED)
    expect(toggleDelete(EMPTY_STAGED, readOnly, 0)).toEqual(EMPTY_STAGED)
    expect(changeCount(editCell(EMPTY_STAGED, readOnly, 0, 'name', 'Al'))).toBe(0)
  })

  it('ignores edits and deletes on a row whose key cell is truncated', () => {
    const truncatedKey = {
      ...page,
      rows: [[{ v: 'x', truncated: true as const }, { v: 'a' }, { v: null }]]
    }
    expect(editCell(EMPTY_STAGED, truncatedKey, 0, 'name', 'Al')).toEqual(EMPTY_STAGED)
    expect(toggleDelete(EMPTY_STAGED, truncatedKey, 0)).toEqual(EMPTY_STAGED)
    expect(changeCount(toggleDelete(EMPTY_STAGED, truncatedKey, 0))).toBe(0)
  })

  it('ignores an edit to a column the page does not have', () => {
    expect(editCell(EMPTY_STAGED, page, 0, 'nope', 'x')).toEqual(EMPTY_STAGED)
    expect(changeCount(editCell(EMPTY_STAGED, page, 0, 'nope', 'x'))).toBe(0)
  })
})

describe('draftPlaceholder', () => {
  it('shows the default, else auto for auto_increment, else NULL when nullable, else nothing', () => {
    expect(draftPlaceholder({ ...col('a'), default: "'x'" })).toBe("'x'")
    expect(draftPlaceholder({ ...col('a'), nullable: false, extra: 'auto_increment' })).toBe('auto')
    expect(draftPlaceholder(col('a'))).toBe('NULL')
    expect(draftPlaceholder({ ...col('a'), nullable: false })).toBe('')
  })
})

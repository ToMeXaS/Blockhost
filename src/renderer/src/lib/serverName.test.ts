import { describe, expect, it } from 'vitest'
import { freeServerName, serverNameError } from './serverName'

const servers = [{ name: 'Survival' }]

describe('serverNameError', () => {
  it('accepts a normal name', () => {
    expect(serverNameError('My server (1.21)', servers)).toBeNull()
  })

  it('trims before checking', () => {
    expect(serverNameError('  Creative  ', servers)).toBeNull()
    expect(serverNameError('   ', servers)).toBe('Enter a name')
  })

  it('rejects unsupported characters', () => {
    expect(serverNameError('a/b', servers)).toBe(
      'Use letters, numbers, spaces, dots, dashes or brackets'
    )
  })

  it('rejects names made only of dots, or ending with a dot', () => {
    expect(serverNameError('..', servers)).toBe('This name is not allowed')
    expect(serverNameError('server.', servers)).toBe('The name cannot end with a dot or space')
  })

  it('rejects Windows device names', () => {
    expect(serverNameError('con', servers)).toBe('This name is reserved by Windows')
    expect(serverNameError('LPT1.txt', servers)).toBe('This name is reserved by Windows')
  })

  it('rejects a name another server already uses, ignoring case', () => {
    expect(serverNameError('survival', servers)).toBe('Another server already uses this name')
  })
})

describe('freeServerName', () => {
  it('keeps a name nobody uses', () => {
    expect(freeServerName('Paper 1.21', servers)).toBe('Paper 1.21')
  })

  it('counts up past names that are taken, ignoring case', () => {
    expect(freeServerName('Survival', [{ name: 'survival' }, { name: 'Survival 2' }])).toBe(
      'Survival 3'
    )
  })
})

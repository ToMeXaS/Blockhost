import { describe, expect, it } from 'vitest'
import { quitBlocker } from './quitGuard'

describe('quitBlocker', () => {
  it('lets an idle app quit', () => {
    expect(quitBlocker({ quitting: false, restoring: false, activeServers: 0 })).toBeNull()
  })

  it('asks first while servers are running', () => {
    expect(quitBlocker({ quitting: false, restoring: false, activeServers: 2 })).toBe('servers')
  })

  it('refuses during a restore, even when servers are running too', () => {
    expect(quitBlocker({ quitting: false, restoring: true, activeServers: 0 })).toBe('restore')
    expect(quitBlocker({ quitting: false, restoring: true, activeServers: 2 })).toBe('restore')
  })

  it('does not get in the way of a quit already under way', () => {
    expect(quitBlocker({ quitting: true, restoring: false, activeServers: 1 })).toBeNull()
  })
})

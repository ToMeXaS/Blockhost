import { describe, expect, it } from 'vitest'
import { hidesOnClose, quitBlocker } from './quitGuard'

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

describe('hidesOnClose', () => {
  it('hides the window while a server is up', () => {
    expect(hidesOnClose({ quitting: false, keepRunning: true, activeServers: 1 })).toBe(true)
  })

  it('closes for real when nothing runs, the option is off, or the app is quitting', () => {
    expect(hidesOnClose({ quitting: false, keepRunning: true, activeServers: 0 })).toBe(false)
    expect(hidesOnClose({ quitting: false, keepRunning: false, activeServers: 1 })).toBe(false)
    expect(hidesOnClose({ quitting: true, keepRunning: true, activeServers: 1 })).toBe(false)
  })
})

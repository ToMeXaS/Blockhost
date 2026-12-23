import { describe, expect, it } from 'vitest'
import { internetAccess } from './joinInfo'

const base = { status: 'running' as const, port: 25565 }

describe('internetAccess', () => {
  it('is off until the user sets something up', () => {
    expect(internetAccess(base, null)).toEqual({ state: 'off' })
    expect(internetAccess({ ...base, upnp: false, tunnel: { enabled: false } }, null)).toEqual({
      state: 'off'
    })
  })

  it('shows the router address while the port is open', () => {
    const upnp = { serverId: 'a', state: 'open' as const, address: '203.0.113.24:25565' }
    expect(internetAccess({ ...base, upnp: true }, upnp)).toEqual({
      state: 'ready',
      address: '203.0.113.24:25565'
    })
  })

  it('shows the playit address, also while the server is stopped', () => {
    const tunnel = { enabled: true, address: 'cool.playit.gg' }
    expect(internetAccess({ ...base, tunnel }, null)).toEqual({
      state: 'ready',
      address: 'cool.playit.gg'
    })
    expect(internetAccess({ ...base, status: 'stopped', tunnel }, null).state).toBe('ready')
  })

  it('waits while the router port opens or the server is not running', () => {
    const opening = { serverId: 'a', state: 'opening' as const }
    expect(internetAccess({ ...base, upnp: true }, opening)).toEqual({ state: 'opening' })
    expect(internetAccess({ ...base, status: 'stopped', upnp: true }, null)).toEqual({
      state: 'waiting'
    })
  })

  it('reports a router that refused', () => {
    const upnp = { serverId: 'a', state: 'error' as const, message: 'No' }
    expect(internetAccess({ ...base, upnp: true }, upnp)).toEqual({ state: 'problem' })
  })

  it('prefers a working playit address over a router problem', () => {
    const upnp = { serverId: 'a', state: 'error' as const, message: 'No' }
    const tunnel = { enabled: true, address: 'cool.playit.gg' }
    expect(internetAccess({ ...base, upnp: true, tunnel }, upnp).state).toBe('ready')
  })
})

import { describe, expect, it } from 'vitest'
import { orderLanIps } from './lanAddresses'

describe('orderLanIps', () => {
  it('puts the usual home network first and VPN and virtual adapters last', () => {
    expect(orderLanIps(['100.66.150.92', '192.168.56.1', '172.29.112.1', '192.168.0.211'])).toEqual(
      ['192.168.0.211', '172.29.112.1', '100.66.150.92', '192.168.56.1']
    )
  })

  it('prefers a 10.x network over a 172.x one, which is often virtual', () => {
    expect(orderLanIps(['172.20.0.1', '10.0.0.5'])).toEqual(['10.0.0.5', '172.20.0.1'])
  })

  it('keeps the order of addresses of the same kind and does not change its input', () => {
    const ips = ['192.168.1.9', '192.168.1.4']
    expect(orderLanIps(ips)).toEqual(ips)
    expect(orderLanIps([])).toEqual([])
  })
})

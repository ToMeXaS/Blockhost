import { describe, expect, it } from 'vitest'
import { AppError } from '../errors'
import {
  addMapping,
  createUpnpTransport,
  deleteMapping,
  elements,
  externalIp,
  findGateway,
  getMapping,
  isOurs,
  isSharedIpv4,
  listMappings,
  MAX_BODY_BYTES,
  ssdpLocation,
  UNSUPPORTED,
  type Gateway,
  type SsdpReply,
  type UpnpTransport
} from './upnp'

const IP1 = 'urn:schemas-upnp-org:service:WANIPConnection:1'
const PPP1 = 'urn:schemas-upnp-org:service:WANPPPConnection:1'

const service = (type: string, control: string): string =>
  `<service><serviceType>${type}</serviceType><serviceId>x</serviceId><controlURL>${control}</controlURL></service>`

const description = (services: string, urlBase?: string): string =>
  `<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0">${
    urlBase ? `<URLBase>${urlBase}</URLBase>` : ''
  }<device><deviceList><device><serviceList>${services}</serviceList></device></deviceList></device></root>`

const fault = (code: number): { status: number; body: string } => ({
  status: 500,
  body: `<s:Envelope><s:Body><s:Fault><detail><UPnPError><errorCode>${code}</errorCode></UPnPError></detail></s:Fault></s:Body></s:Envelope>`
})

const ok = (inner = ''): { status: number; body: string } => ({
  status: 200,
  body: `<s:Envelope><s:Body><u:Response>${inner}</u:Response></s:Body></s:Envelope>`
})

function fakeTransport(opts: {
  locations?: string[]
  replies?: SsdpReply[]
  pages?: Record<string, string>
  soap?: (action: string, body: string) => { status: number; body: string }
}) {
  const calls: { url: string; action: string; body: string }[] = []
  const gets: string[] = []
  const t: UpnpTransport = {
    discover: async () =>
      opts.replies ??
      (opts.locations ?? []).map((location) => ({ location, from: new URL(location).hostname })),
    get: async (url) => {
      gets.push(url)
      const page = opts.pages?.[url]
      if (page === undefined) throw new Error(`no page ${url}`)
      return page
    },
    soap: async (url, action, body) => {
      calls.push({ url, action, body })
      return opts.soap ? opts.soap(action, body) : ok()
    },
    localAddress: async () => '192.168.1.20'
  }
  return { t, calls, gets }
}

const GW: Gateway = {
  controlUrl: 'http://192.168.1.1:5000/ctl/IPConn',
  serviceType: IP1,
  localAddress: '192.168.1.20'
}

describe('findGateway', () => {
  it('picks WANIPConnection over others and resolves a relative control URL', async () => {
    const loc = 'http://192.168.1.1:5000/rootDesc.xml'
    const { t } = fakeTransport({
      locations: [loc],
      pages: {
        [loc]: description(service(PPP1, '/ctl/PPP') + service(IP1, '/ctl/IPConn'))
      }
    })
    expect(await findGateway(t)).toEqual({
      controlUrl: 'http://192.168.1.1:5000/ctl/IPConn',
      serviceType: IP1,
      localAddress: '192.168.1.20'
    })
  })

  it('falls back to WANPPPConnection', async () => {
    const loc = 'http://192.168.1.1:5000/rootDesc.xml'
    const { t } = fakeTransport({
      locations: [loc],
      pages: { [loc]: description(service(PPP1, 'ctl/PPP')) }
    })
    expect((await findGateway(t))?.controlUrl).toBe('http://192.168.1.1:5000/ctl/PPP')
  })

  it('resolves the control URL against URLBase', async () => {
    const loc = 'http://192.168.1.1:5000/desc/root.xml'
    const { t } = fakeTransport({
      locations: [loc],
      pages: { [loc]: description(service(IP1, 'upnp/control'), 'http://192.168.1.1:49000/') }
    })
    expect((await findGateway(t))?.controlUrl).toBe('http://192.168.1.1:49000/upnp/control')
  })

  it('returns null when no router answers', async () => {
    const { t } = fakeTransport({ locations: [] })
    expect(await findGateway(t)).toBeNull()
  })

  it('returns null when the router has no WAN connection service', async () => {
    const loc = 'http://192.168.1.1:5000/rootDesc.xml'
    const { t } = fakeTransport({
      locations: [loc],
      pages: {
        [loc]: description(service('urn:schemas-upnp-org:service:Layer3Forwarding:1', '/l3'))
      }
    })
    expect(await findGateway(t)).toBeNull()
  })

  it('ignores locations that are not on the local network', async () => {
    const loc = 'http://203.0.113.5/rootDesc.xml'
    const { t } = fakeTransport({
      locations: [loc],
      pages: { [loc]: description(service(IP1, '/ctl')) }
    })
    expect(await findGateway(t)).toBeNull()
  })

  it('ignores a control URL that points at another host', async () => {
    const loc = 'http://192.168.1.1:5000/rootDesc.xml'
    const { t } = fakeTransport({
      locations: [loc],
      pages: { [loc]: description(service(IP1, 'http://192.168.1.50/ctl')) }
    })
    expect(await findGateway(t)).toBeNull()
  })
})

describe('SOAP actions', () => {
  it('sends AddPortMapping with port, protocol, client, description and lease', async () => {
    const { t, calls } = fakeTransport({})
    await addMapping(t, GW, {
      port: 25565,
      description: 'Blockhost A&B (abcd1234)',
      leaseSeconds: 3600
    })
    expect(calls).toHaveLength(1)
    const { url, action, body } = calls[0]
    expect(url).toBe(GW.controlUrl)
    expect(action).toBe(`${IP1}#AddPortMapping`)
    expect(body).toContain('<NewExternalPort>25565</NewExternalPort>')
    expect(body).toContain('<NewInternalPort>25565</NewInternalPort>')
    expect(body).toContain('<NewProtocol>TCP</NewProtocol>')
    expect(body).toContain('<NewInternalClient>192.168.1.20</NewInternalClient>')
    expect(body).toContain(
      '<NewPortMappingDescription>Blockhost A&amp;B (abcd1234)</NewPortMappingDescription>'
    )
    expect(body).toContain('<NewLeaseDuration>3600</NewLeaseDuration>')
    expect(body).toContain(`xmlns:u="${IP1}"`)
  })

  it('turns a router fault into UPNP_FAILED with the error code', async () => {
    const { t } = fakeTransport({ soap: () => fault(718) })
    const err = await addMapping(t, GW, {
      port: 25565,
      description: 'x',
      leaseSeconds: 3600
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AppError)
    expect((err as AppError).code).toBe('UPNP_FAILED')
    expect((err as AppError).message).toBe('The router refused to open the port (error 718).')
  })

  it('retries with a permanent lease when the router only supports those', async () => {
    const { t, calls } = fakeTransport({
      soap: (_a, body) => (body.includes('<NewLeaseDuration>3600<') ? fault(725) : ok())
    })
    await addMapping(t, GW, { port: 25565, description: 'x', leaseSeconds: 3600 })
    expect(calls).toHaveLength(2)
    expect(calls[1].body).toContain('<NewLeaseDuration>0</NewLeaseDuration>')
  })

  it('sends DeletePortMapping for TCP', async () => {
    const { t, calls } = fakeTransport({})
    await deleteMapping(t, GW, 25570)
    expect(calls[0].action).toBe(`${IP1}#DeletePortMapping`)
    expect(calls[0].body).toContain('<NewExternalPort>25570</NewExternalPort>')
    expect(calls[0].body).toContain('<NewProtocol>TCP</NewProtocol>')
  })

  it('reads the external IP address', async () => {
    const { t } = fakeTransport({
      soap: () => ok('<NewExternalIPAddress>198.51.100.7</NewExternalIPAddress>')
    })
    expect(await externalIp(t, GW)).toBe('198.51.100.7')
  })

  it('returns null for a missing external IP address', async () => {
    const { t } = fakeTransport({ soap: () => fault(501) })
    expect(await externalIp(t, GW)).toBeNull()
  })

  it('lists TCP mappings until the router reports the end', async () => {
    const entries = [
      { port: 25565, proto: 'TCP', desc: 'Blockhost A (abcd1234)', client: '192.168.1.20' },
      { port: 3074, proto: 'UDP', desc: 'Xbox', client: '192.168.1.30' },
      { port: 8080, proto: 'TCP', desc: 'Web', client: '192.168.1.40' }
    ]
    const { t, calls } = fakeTransport({
      soap: (_a, body) => {
        const index = Number(/<NewPortMappingIndex>(\d+)</.exec(body)![1])
        const e = entries[index]
        if (!e) return fault(713)
        return ok(
          `<NewExternalPort>${e.port}</NewExternalPort><NewProtocol>${e.proto}</NewProtocol>` +
            `<NewInternalClient>${e.client}</NewInternalClient><NewPortMappingDescription>${e.desc}</NewPortMappingDescription>`
        )
      }
    })
    expect(await listMappings(t, GW)).toEqual([
      { port: 25565, description: 'Blockhost A (abcd1234)', client: '192.168.1.20' },
      { port: 8080, description: 'Web', client: '192.168.1.40' }
    ])
    expect(calls).toHaveLength(4)
  })
})

describe('findGateway safety', () => {
  const loc = 'http://192.168.1.1:5000/rootDesc.xml'

  it('ignores a LOCATION whose host is not the device that replied', async () => {
    const { t, gets } = fakeTransport({
      replies: [{ location: loc, from: '192.168.1.66' }],
      pages: { [loc]: description(service(IP1, '/ctl')) }
    })
    expect(await findGateway(t)).toBeNull()
    expect(gets).toEqual([])
  })

  it('fetches at most 8 distinct descriptions', async () => {
    const replies = Array.from({ length: 20 }, (_, i) => ({
      location: `http://192.168.1.${i + 2}/d.xml`,
      from: `192.168.1.${i + 2}`
    }))
    const { t, gets } = fakeTransport({ replies: [replies[0], replies[0], ...replies], pages: {} })
    expect(await findGateway(t)).toBeNull()
    expect(gets).toHaveLength(8)
    expect(new Set(gets).size).toBe(8)
  })

  it('reads the LOCATION header of an SSDP reply', () => {
    const reply = [
      'HTTP/1.1 200 OK',
      'CACHE-CONTROL: max-age=120',
      'location: http://192.168.1.1:5000/d.xml',
      '',
      ''
    ].join('\r\n')
    expect(ssdpLocation(reply)).toBe('http://192.168.1.1:5000/d.xml')
    expect(ssdpLocation('HTTP/1.1 200 OK\r\n\r\n')).toBeNull()
  })
})

describe('XML scanning', () => {
  it('finds elements with prefixes, attributes and any case', () => {
    const xml = '<a:Foo x="1">one</a:Foo><FOO>two</FOO><foobar>no</foobar><foo/>'
    expect(elements(xml, 'foo')).toEqual(['one', 'two', ''])
  })

  it('copes with malformed XML', () => {
    expect(elements('<foo>never closed', 'foo')).toEqual([])
    expect(elements('<foo', 'foo')).toEqual([])
    expect(elements('<<<>>></foo><foo>x</foo>', 'foo')).toEqual(['x'])
    expect(elements('', 'foo')).toEqual([])
  })

  it('parses a malformed description without a gateway', async () => {
    const loc = 'http://192.168.1.1/d.xml'
    const { t } = fakeTransport({
      locations: [loc],
      pages: { [loc]: '<root><service><serviceType>' + IP1 + '<controlURL>/c' }
    })
    expect(await findGateway(t)).toBeNull()
  })

  it('scans hostile input in linear time', () => {
    const started = Date.now()
    expect(elements('<service '.repeat(20_000) + '<service>'.repeat(20_000), 'service')).toEqual([])
    expect(elements('<a>' + '<b>'.repeat(50_000), 'b')).toEqual([])
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe('real transport HTTP', () => {
  function fakeFetch(respond: () => Response) {
    const inits: RequestInit[] = []
    const fn = (async (_url: string, init: RequestInit) => {
      inits.push(init)
      return respond()
    }) as unknown as typeof fetch
    return { fn, inits }
  }

  it('refuses redirects on GET and SOAP', async () => {
    const { fn, inits } = fakeFetch(() => new Response('<root/>'))
    const t = createUpnpTransport(fn, () => [])
    expect(await t.get('http://192.168.1.1/d.xml')).toBe('<root/>')
    expect((await t.soap('http://192.168.1.1/ctl', 'x#y', '<b/>')).body).toBe('<root/>')
    expect(inits.map((i) => i.redirect)).toEqual(['error', 'error'])
  })

  it('rejects an oversized description', async () => {
    const { fn } = fakeFetch(() => new Response('x'.repeat(MAX_BODY_BYTES + 1)))
    const t = createUpnpTransport(fn, () => [])
    await expect(t.get('http://192.168.1.1/d.xml')).rejects.toMatchObject({
      code: 'UPNP_FAILED',
      message: 'The router sent a reply that is too large.'
    })
  })

  it('rejects an oversized SOAP reply streamed without a length', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 20; i++) c.enqueue(new Uint8Array(8 * 1024))
        c.close()
      }
    })
    const { fn } = fakeFetch(() => new Response(stream))
    const t = createUpnpTransport(fn, () => [])
    await expect(t.soap('http://192.168.1.1/ctl', 'x#y', '<b/>')).rejects.toMatchObject({
      message: 'The router sent a reply that is too large.'
    })
  })

  it('reports an unreachable router', async () => {
    const fn = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const t = createUpnpTransport(fn, () => [])
    await expect(t.get('http://192.168.1.1/d.xml')).rejects.toMatchObject({
      message: 'Could not reach the router.'
    })
  })
})

describe('getMapping', () => {
  it('returns null when the router has no entry', async () => {
    const { t, calls } = fakeTransport({ soap: () => fault(714) })
    expect(await getMapping(t, GW, 25565)).toBeNull()
    expect(calls[0].action).toBe(`${IP1}#GetSpecificPortMappingEntry`)
    expect(calls[0].body).toContain('<NewProtocol>TCP</NewProtocol>')
  })

  it('returns the entry and tells ours apart', async () => {
    const { t } = fakeTransport({
      soap: () =>
        ok(
          '<NewInternalClient>192.168.1.20</NewInternalClient>' +
            '<NewPortMappingDescription>Blockhost A (abcd1234)</NewPortMappingDescription>'
        )
    })
    const entry = await getMapping(t, GW, 25565)
    expect(entry).toEqual({ description: 'Blockhost A (abcd1234)', client: '192.168.1.20' })
    expect(isOurs(GW, entry as { description: string; client: string })).toBe(true)
    expect(isOurs(GW, { description: 'NAS', client: '192.168.1.20' })).toBe(false)
    expect(isOurs(GW, { description: 'Blockhost A (abcd1234)', client: '192.168.1.30' })).toBe(
      false
    )
  })

  it('throws on other faults', async () => {
    const { t } = fakeTransport({ soap: () => fault(501) })
    await expect(getMapping(t, GW, 25565)).rejects.toMatchObject({ code: 'UPNP_FAILED' })
    const { t: t2 } = fakeTransport({ soap: () => ({ status: 500, body: '' }) })
    await expect(getMapping(t2, GW, 25565)).rejects.toMatchObject({ code: 'UPNP_FAILED' })
  })

  it.each([fault(401), fault(602), { status: 404, body: 'Not Found' }, { status: 501, body: '' }])(
    'reports a router that cannot answer as unsupported (%o)',
    async (reply) => {
      const { t } = fakeTransport({ soap: () => reply })
      expect(await getMapping(t, GW, 25565)).toBe(UNSUPPORTED)
    }
  )
})

describe('listMappings limit', () => {
  it('reports when it stops at 64 entries', async () => {
    const { t } = fakeTransport({
      soap: (_a, body) => {
        const index = Number(/<NewPortMappingIndex>(\d+)</.exec(body)![1])
        return ok(
          `<NewExternalPort>${1000 + index}</NewExternalPort><NewProtocol>TCP</NewProtocol>`
        )
      }
    })
    let limited = 0
    expect(await listMappings(t, GW, () => limited++)).toHaveLength(64)
    expect(limited).toBe(1)
  })
})

describe('isSharedIpv4', () => {
  it('flags addresses the internet cannot reach', () => {
    for (const ip of [
      '192.0.0.2',
      '0.1.2.3',
      '127.0.0.1',
      '169.254.3.4',
      '198.18.0.1',
      '198.19.255.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.1',
      '192.168.0.1',
      '100.64.0.1',
      '100.127.1.1'
    ])
      expect(isSharedIpv4(ip)).toBe(true)
    for (const ip of [
      '8.8.8.8',
      '192.0.1.1',
      '198.20.0.1',
      '172.32.0.1',
      '100.128.0.1',
      '198.51.100.7'
    ])
      expect(isSharedIpv4(ip)).toBe(false)
  })
})

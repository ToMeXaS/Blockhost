import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ServerRecord, ServerStatus, UpnpStatus } from '../../shared/types'
import { ServerStore } from '../servers/store'
import { tempDir } from '../test-utils'
import type { UpnpTransport } from './upnp'
import {
  CGNAT_MESSAGE,
  DOUBLE_NAT_MESSAGE,
  GATEWAY_CACHE_MS,
  NO_ROUTER_MESSAGE,
  PORT_CHANGED_MESSAGE,
  UPNP_RENEW_MS,
  UpnpService,
  mappingDescription
} from './upnpService'

const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ID2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const LOCATION = 'http://192.168.1.1:5000/rootDesc.xml'
const CONTROL = 'http://192.168.1.1:5000/ctl/IPConn'
const LAN = '192.168.1.20'
const IP1 = 'urn:schemas-upnp-org:service:WANIPConnection:1'

const record = (id: string, name: string, port: number, upnp?: boolean): ServerRecord => ({
  id,
  name,
  type: 'paper',
  mcVersion: '1.21.4',
  dir: `C:/servers/${name}`,
  ramMb: 2048,
  port,
  jvmArgs: [],
  installState: 'ready',
  createdAt: '2026-10-18T12:00:00.000Z',
  ...(upnp !== undefined ? { upnp } : {})
})

const arg = (body: string, name: string): string | undefined =>
  new RegExp(`<${name}>([^<]*)</${name}>`).exec(body)?.[1]

interface Mapping {
  port: number
  client: string
  description: string
  protocol: string
}

/** A fake router that keeps its port mappings in memory. */
function fakeRouter() {
  const router = {
    present: true,
    discovers: 0,
    externalIp: '198.51.100.7',
    mappings: [] as Mapping[],
    fail: null as number | null,
    /** Reply to GetSpecificPortMappingEntry with this UPnP error, or bare HTTP status. */
    specific: null as { code: number } | { http: number } | null,
    actions: [] as string[]
  }
  const reply = (inner = ''): { status: number; body: string } => ({
    status: 200,
    body: `<s:Envelope><s:Body><u:R>${inner}</u:R></s:Body></s:Envelope>`
  })
  const fault = (code: number): { status: number; body: string } => ({
    status: 500,
    body: `<s:Envelope><s:Body><s:Fault><detail><UPnPError><errorCode>${code}</errorCode></UPnPError></detail></s:Fault></s:Body></s:Envelope>`
  })
  const transport: UpnpTransport = {
    discover: async () => {
      router.discovers++
      return router.present ? [{ location: LOCATION, from: '192.168.1.1' }] : []
    },
    get: async () =>
      `<root><device><serviceList><service><serviceType>${IP1}</serviceType><controlURL>/ctl/IPConn</controlURL></service></serviceList></device></root>`,
    localAddress: async () => LAN,
    soap: async (url, action, body) => {
      expect(url).toBe(CONTROL)
      const name = action.split('#')[1]
      router.actions.push(name)
      const port = Number(arg(body, 'NewExternalPort'))
      switch (name) {
        case 'GetExternalIPAddress':
          return reply(`<NewExternalIPAddress>${router.externalIp}</NewExternalIPAddress>`)
        case 'AddPortMapping': {
          if (router.fail) return fault(router.fail)
          router.mappings = router.mappings.filter((m) => m.port !== port)
          router.mappings.push({
            port,
            client: arg(body, 'NewInternalClient')!,
            description: arg(body, 'NewPortMappingDescription')!,
            protocol: arg(body, 'NewProtocol')!
          })
          return reply()
        }
        case 'DeletePortMapping': {
          const before = router.mappings.length
          router.mappings = router.mappings.filter((m) => m.port !== port)
          return before === router.mappings.length ? fault(714) : reply()
        }
        case 'GetSpecificPortMappingEntry': {
          const sp = router.specific
          if (sp && 'code' in sp) return fault(sp.code)
          if (sp) return { status: sp.http, body: 'Not Found' }
          const m = router.mappings.find((x) => x.port === port)
          if (!m) return fault(714)
          return reply(
            `<NewInternalClient>${m.client}</NewInternalClient>` +
              `<NewPortMappingDescription>${m.description}</NewPortMappingDescription>`
          )
        }
        case 'GetGenericPortMappingEntry': {
          const m = router.mappings[Number(arg(body, 'NewPortMappingIndex'))]
          if (!m) return fault(713)
          return reply(
            `<NewExternalPort>${m.port}</NewExternalPort><NewProtocol>${m.protocol}</NewProtocol>` +
              `<NewInternalClient>${m.client}</NewInternalClient><NewPortMappingDescription>${m.description}</NewPortMappingDescription>`
          )
        }
      }
      return fault(401)
    }
  }
  return { router, transport }
}

interface Timer {
  fn: () => void
  at: number
  cleared: boolean
}

async function setup(opts: { upnp?: boolean; publicIp?: string | null } = {}) {
  const store = new ServerStore(join(await tempDir(), 'servers.json'))
  await store.load()
  await store.add(record(ID, 'Survival', 25565, opts.upnp ?? true))
  await store.add(record(ID2, 'Creative', 25570, opts.upnp ?? true))
  const statuses = new Map<string, ServerStatus>()
  const { router, transport } = fakeRouter()
  let clock = 1_000_000
  let pub: string | null = opts.publicIp === undefined ? '198.51.100.7' : opts.publicIp
  const timers: Timer[] = []
  const emitted: UpnpStatus[] = []
  const logs: string[] = []
  const service = new UpnpService({
    transport,
    store,
    status: (id) => statuses.get(id) ?? 'stopped',
    publicIp: async () => pub,
    emit: (s) => void emitted.push(s),
    log: (m) => void logs.push(m),
    now: () => clock,
    setTimer: (fn, ms) => {
      const t: Timer = { fn, at: clock + ms, cleared: false }
      timers.push(t)
      return t
    },
    clearTimer: (h) => {
      ;(h as Timer).cleared = true
    }
  })
  const idle = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
  }
  const setStatus = async (id: string, status: ServerStatus): Promise<void> => {
    statuses.set(id, status)
    service.onServerStatus({ serverId: id, status })
    await idle()
  }
  const advance = async (ms: number): Promise<void> => {
    clock += ms
    for (const t of timers.filter((x) => !x.cleared && x.at <= clock)) {
      t.cleared = true
      t.fn()
    }
    await idle()
  }
  return {
    store,
    router,
    service,
    emitted,
    logs,
    timers,
    setStatus,
    advance,
    idle,
    setPublicIp: (ip: string | null) => {
      pub = ip
    }
  }
}

describe('UpnpService', () => {
  it('opens the port when the server runs and reports the public address', async () => {
    const { router, service, emitted, setStatus } = await setup()
    expect(service.status(ID)).toEqual({ serverId: ID, state: 'waiting' })
    await setStatus(ID, 'starting')
    expect(router.mappings).toEqual([])
    await setStatus(ID, 'running')
    expect(router.mappings).toEqual([
      {
        port: 25565,
        client: LAN,
        description: `Blockhost Survival (aaaaaaaa)`,
        protocol: 'TCP'
      }
    ])
    expect(service.status(ID)).toEqual({
      serverId: ID,
      state: 'open',
      address: '198.51.100.7:25565'
    })
    expect(emitted.map((e) => e.state)).toEqual(['opening', 'open'])
  })

  it('maps nothing when UPnP is off', async () => {
    const { router, service, setStatus } = await setup({ upnp: false })
    await setStatus(ID, 'running')
    expect(router.actions).toEqual([])
    expect(service.status(ID)).toEqual({ serverId: ID, state: 'off' })
  })

  it('falls back to the router address when the public IP is unknown', async () => {
    const { service, setStatus } = await setup({ publicIp: null })
    await setStatus(ID, 'running')
    expect(service.status(ID).address).toBe('198.51.100.7:25565')
  })

  it('reports no router', async () => {
    const { router, service, setStatus } = await setup()
    router.present = false
    await setStatus(ID, 'running')
    expect(service.status(ID)).toEqual({
      serverId: ID,
      state: 'no-router',
      message: NO_ROUTER_MESSAGE
    })
  })

  it.each(['10.20.30.40', '100.72.1.2', '192.168.0.2'])(
    'detects CGNAT from a shared router address %s',
    async (ip) => {
      const { router, service, setStatus } = await setup({ publicIp: null })
      router.externalIp = ip
      await setStatus(ID, 'running')
      expect(service.status(ID)).toEqual({ serverId: ID, state: 'cgnat', message: CGNAT_MESSAGE })
      expect(router.actions).not.toContain('AddPortMapping')
      expect(router.mappings).toEqual([])
    }
  )

  it('treats a public IP that differs from the router address as CGNAT (double NAT)', async () => {
    const { router, service, setStatus } = await setup({ publicIp: '203.0.113.9' })
    await setStatus(ID, 'running')
    expect(service.status(ID)).toEqual({
      serverId: ID,
      state: 'cgnat',
      message: DOUBLE_NAT_MESSAGE
    })
    expect(router.mappings).toEqual([])
  })

  it('never takes over a port forwarded to something else', async () => {
    const { router, service, setStatus } = await setup()
    const nas = { port: 25565, client: '192.168.1.50', description: 'NAS', protocol: 'TCP' }
    router.mappings.push({ ...nas })
    await setStatus(ID, 'running')
    expect(service.status(ID)).toEqual({
      serverId: ID,
      state: 'error',
      message: 'Port 25565 is already forwarded on your router to something else.'
    })
    expect(router.actions).not.toContain('AddPortMapping')
    await setStatus(ID, 'stopped')
    expect(router.mappings).toEqual([nas])
    expect(router.actions).not.toContain('DeletePortMapping')
  })

  it('treats a Blockhost entry for another PC as someone else', async () => {
    const { router, service, setStatus } = await setup()
    router.mappings.push({
      port: 25565,
      client: '192.168.1.51',
      description: 'Blockhost Other (cccccccc)',
      protocol: 'TCP'
    })
    await setStatus(ID, 'running')
    expect(service.status(ID).state).toBe('error')
    expect(router.mappings).toHaveLength(1)
  })

  it('takes over its own leftover entry', async () => {
    const { router, service, setStatus } = await setup()
    router.mappings.push({
      port: 25565,
      client: LAN,
      description: 'Blockhost Survival (aaaaaaaa)',
      protocol: 'TCP'
    })
    await setStatus(ID, 'running')
    expect(service.status(ID).state).toBe('open')
  })

  it('does not delete a port that something else took after ours expired', async () => {
    const { router, setStatus } = await setup()
    await setStatus(ID, 'running')
    const other = { port: 25565, client: '192.168.1.50', description: 'NAS', protocol: 'TCP' }
    router.mappings = [{ ...other }]
    await setStatus(ID, 'stopped')
    expect(router.mappings).toEqual([other])
    expect(router.actions).not.toContain('DeletePortMapping')
  })

  it('stops renewing, and never deletes, a port that something else took', async () => {
    const { router, service, setStatus, advance } = await setup()
    await setStatus(ID, 'running')
    const other = { port: 25565, client: '192.168.1.50', description: 'NAS', protocol: 'TCP' }
    router.mappings = [{ ...other }]
    await advance(UPNP_RENEW_MS)
    expect(service.status(ID).state).toBe('error')
    expect(router.mappings).toEqual([other])
    await advance(UPNP_RENEW_MS)
    await setStatus(ID, 'stopped')
    expect(router.mappings).toEqual([other])
    expect(router.actions.filter((a) => a === 'AddPortMapping')).toHaveLength(1)
    expect(router.actions).not.toContain('DeletePortMapping')
  })

  it.each([{ code: 401 }, { code: 602 }, { http: 404 }, { http: 501 }])(
    'maps and later deletes when the router cannot check ownership (%o)',
    async (specific) => {
      const { router, service, setStatus } = await setup()
      router.specific = specific
      await setStatus(ID, 'running')
      expect(service.status(ID).state).toBe('open')
      expect(router.mappings.map((m) => m.port)).toEqual([25565])
      await setStatus(ID, 'stopped')
      expect(router.mappings).toEqual([])
    }
  )

  it('fails closed on any other ownership check error', async () => {
    const { router, service, setStatus } = await setup()
    router.specific = { code: 501 }
    await setStatus(ID, 'running')
    expect(service.status(ID)).toEqual({
      serverId: ID,
      state: 'error',
      message: 'The router refused to open the port (error 501).'
    })
    expect(router.actions).not.toContain('AddPortMapping')
  })

  it('reports a router refusal as an error', async () => {
    const { router, service, setStatus } = await setup()
    router.fail = 718
    await setStatus(ID, 'running')
    expect(service.status(ID)).toEqual({
      serverId: ID,
      state: 'error',
      message: 'The router refused to open the port (error 718).'
    })
  })

  it('retry opens the port after a failure', async () => {
    const { router, service, setStatus } = await setup()
    router.fail = 718
    await setStatus(ID, 'running')
    router.fail = null
    expect((await service.retry(ID)).state).toBe('open')
    expect(router.mappings.map((m) => m.port)).toEqual([25565])
  })

  it.each(['stopping', 'crashed'] as const)('closes the port on %s', async (status) => {
    const { router, service, setStatus } = await setup()
    await setStatus(ID, 'running')
    await setStatus(ID, status)
    expect(router.mappings).toEqual([])
    expect(service.status(ID)).toEqual({ serverId: ID, state: 'waiting' })
  })

  it('opens and closes when toggled while running', async () => {
    const { store, router, service, setStatus } = await setup({ upnp: false })
    await setStatus(ID, 'running')
    expect((await service.setEnabled(ID, true)).state).toBe('open')
    expect(store.get(ID).upnp).toBe(true)
    expect(router.mappings).toHaveLength(1)
    expect(await service.setEnabled(ID, false)).toEqual({ serverId: ID, state: 'off' })
    expect(store.get(ID).upnp).toBe(false)
    expect(router.mappings).toEqual([])
  })

  it('applies a toggle saved through a server patch', async () => {
    const { store, router, service, setStatus, idle } = await setup({ upnp: false })
    await setStatus(ID, 'running')
    const before = store.get(ID)
    const after = await store.update(ID, { upnp: true })
    service.onServerUpdated(before, after)
    await idle()
    expect(router.mappings).toHaveLength(1)
  })

  it('closes the port when the server is removed', async () => {
    const { store, router, service, setStatus, idle } = await setup()
    await setStatus(ID, 'running')
    const rec = store.get(ID)
    await store.remove(ID)
    service.onServerRemoved(rec)
    await idle()
    expect(router.mappings).toEqual([])
  })

  it('renews the lease every 30 minutes while open', async () => {
    const { router, setStatus, advance } = await setup()
    await setStatus(ID, 'running')
    const adds = (): number => router.actions.filter((a) => a === 'AddPortMapping').length
    expect(adds()).toBe(1)
    await advance(UPNP_RENEW_MS - 1)
    expect(adds()).toBe(1)
    await advance(1)
    expect(adds()).toBe(2)
    await advance(UPNP_RENEW_MS)
    expect(adds()).toBe(3)
  })

  it('stops renewing once closed', async () => {
    const { router, setStatus, advance } = await setup()
    await setStatus(ID, 'running')
    await setStatus(ID, 'stopped')
    await advance(UPNP_RENEW_MS * 2)
    expect(router.actions.filter((a) => a === 'AddPortMapping')).toHaveLength(1)
  })

  it('reuses the gateway for 10 minutes', async () => {
    const { router, setStatus, advance } = await setup()
    await setStatus(ID, 'running')
    await setStatus(ID2, 'running')
    expect(router.discovers).toBe(1)
    expect(router.mappings.map((m) => m.port).sort()).toEqual([25565, 25570])
    await advance(GATEWAY_CACHE_MS)
    await setStatus(ID, 'stopped')
    await setStatus(ID, 'running')
    expect(router.discovers).toBe(2)
  })

  it('closes the old port when the port changes and opens the new one on the next start', async () => {
    const { store, router, service, setStatus, idle } = await setup()
    await setStatus(ID, 'running')
    const before = store.get(ID)
    const after = await store.update(ID, { port: 25600 })
    service.onServerUpdated(before, after)
    await idle()
    expect(router.mappings).toEqual([])
    expect(service.status(ID)).toEqual({
      serverId: ID,
      state: 'waiting',
      message: PORT_CHANGED_MESSAGE
    })
    await setStatus(ID, 'stopping')
    await setStatus(ID, 'stopped')
    await setStatus(ID, 'running')
    expect(router.mappings.map((m) => m.port)).toEqual([25600])
  })

  it('a patch that turns UPnP on and changes the port waits for the restart', async () => {
    const { store, router, service, setStatus, idle } = await setup({ upnp: false })
    await setStatus(ID, 'running')
    const before = store.get(ID)
    const after = await store.update(ID, { upnp: true, port: 25600 })
    service.onServerUpdated(before, after)
    await idle()
    expect(router.actions).not.toContain('AddPortMapping')
    expect(service.status(ID)).toEqual({
      serverId: ID,
      state: 'waiting',
      message: PORT_CHANGED_MESSAGE
    })
    await setStatus(ID, 'stopped')
    await setStatus(ID, 'running')
    expect(router.mappings.map((m) => m.port)).toEqual([25600])
  })

  it('dispose closes every open port', async () => {
    const { router, service, setStatus } = await setup()
    await setStatus(ID, 'running')
    await setStatus(ID2, 'running')
    expect(router.mappings).toHaveLength(2)
    await service.dispose()
    expect(router.mappings).toEqual([])
    await setStatus(ID, 'running')
    expect(router.mappings).toEqual([])
  })

  it('cleanupStale removes only our leftovers for this PC', async () => {
    const { router, service, setStatus } = await setup()
    await setStatus(ID2, 'running')
    router.mappings.push(
      { port: 25565, client: LAN, description: 'Blockhost Old (aaaaaaaa)', protocol: 'TCP' },
      {
        port: 25580,
        client: '192.168.1.99',
        description: 'Blockhost Other (cccccccc)',
        protocol: 'TCP'
      },
      { port: 8080, client: LAN, description: 'Web server', protocol: 'TCP' }
    )
    await service.cleanupStale()
    expect(router.mappings.map((m) => m.port).sort()).toEqual([25570, 25580, 8080])
  })

  it('cleanupStale does no discovery when no server uses UPnP', async () => {
    const { router, service } = await setup({ upnp: false })
    router.mappings.push({
      port: 25565,
      client: LAN,
      description: 'Blockhost Old (aaaaaaaa)',
      protocol: 'TCP'
    })
    await service.cleanupStale()
    expect(router.discovers).toBe(0)
    expect(router.actions).toEqual([])
    expect(router.mappings).toHaveLength(1)
  })

  it('cleanupStale logs once when the router lists too many mappings', async () => {
    const { router, service, logs } = await setup()
    for (let i = 0; i < 70; i++)
      router.mappings.push({ port: 1000 + i, client: LAN, description: 'x', protocol: 'TCP' })
    await service.cleanupStale()
    await service.cleanupStale()
    expect(logs.filter((l) => l.includes('over 64'))).toHaveLength(1)
  })
})

describe('mappingDescription', () => {
  it('starts with Blockhost and ends with the id prefix', () => {
    expect(mappingDescription({ id: ID, name: 'Mój  serwer' })).toBe(
      'Blockhost Mj serwer (aaaaaaaa)'
    )
  })
})

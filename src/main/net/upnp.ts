import { createSocket } from 'node:dgram'
import { AppError } from '../errors'

/** Network access used by the UPnP client; tests swap in a fake router. */
export interface UpnpTransport {
  /** Sends the SSDP M-SEARCH and returns LOCATION URLs from replies received within timeoutMs. */
  discover(timeoutMs: number): Promise<string[]>
  /** GET returning text (device description XML). */
  get(url: string): Promise<string>
  /** POST a SOAP envelope; `action` is the SOAPAction value (`<serviceType>#<name>`). */
  soap(url: string, action: string, body: string): Promise<{ status: number; body: string }>
  /** This PC's IPv4 address on the route to `host`. */
  localAddress(host: string): Promise<string>
}

export interface Gateway {
  controlUrl: string
  serviceType: string
  localAddress: string
}

export interface UpnpMapping {
  port: number
  description: string
  client: string
}

export const SSDP_ADDRESS = '239.255.255.250'
export const SSDP_PORT = 1900
const SEARCH_TARGETS = [
  'urn:schemas-upnp-org:device:InternetGatewayDevice:1',
  'urn:schemas-upnp-org:device:InternetGatewayDevice:2'
]
/** In order of preference. */
const SERVICE_TYPES = [
  'urn:schemas-upnp-org:service:WANIPConnection:1',
  'urn:schemas-upnp-org:service:WANIPConnection:2',
  'urn:schemas-upnp-org:service:WANPPPConnection:1'
]
const HTTP_TIMEOUT_MS = 5_000
const MAX_LIST_ENTRIES = 64
const ERROR_ONLY_PERMANENT_LEASES = '725'

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

function octets(ip: string): number[] | null {
  const m = IPV4.exec(ip)
  if (!m) return null
  const parts = m.slice(1).map(Number)
  return parts.every((n) => n <= 255) ? parts : null
}

/** RFC 1918 private ranges; where a home router lives. */
export function isLanIpv4(ip: string): boolean {
  const o = octets(ip)
  if (!o) return false
  return o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168)
}

/** Private or carrier-grade NAT (100.64/10): not reachable from the internet. */
export function isSharedIpv4(ip: string): boolean {
  const o = octets(ip)
  if (!o) return false
  return isLanIpv4(ip) || (o[0] === 100 && o[1] >= 64 && o[1] <= 127)
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Text of the first `<name>` element (any namespace prefix), or null. */
function tag(xml: string, name: string): string | null {
  const m = new RegExp(
    `<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`,
    'i'
  ).exec(xml)
  return m ? decodeXml(m[1].trim()) : null
}

function sameHost(a: URL, b: URL): boolean {
  return a.protocol === 'http:' && b.protocol === 'http:' && a.hostname === b.hostname
}

/** Only routers on this network: http and a private IPv4 host. */
function lanUrl(text: string): URL | null {
  try {
    const url = new URL(text)
    return url.protocol === 'http:' && isLanIpv4(url.hostname) ? url : null
  } catch {
    return null
  }
}

/** The WAN connection service from a device description, or null. */
export function parseDescription(
  xml: string,
  location: string
): { controlUrl: string; serviceType: string } | null {
  const loc = lanUrl(location)
  if (!loc) return null
  const urlBase = tag(xml, 'URLBase')
  const base = (urlBase && lanUrl(urlBase)) || loc
  const services: { type: string; control: string }[] = []
  for (const m of xml.matchAll(/<(?:[\w-]+:)?service\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?service>/gi)) {
    const type = tag(m[1], 'serviceType')
    const control = tag(m[1], 'controlURL')
    if (type && control) services.push({ type, control })
  }
  for (const type of SERVICE_TYPES) {
    const svc = services.find((s) => s.type === type)
    if (!svc) continue
    let control: URL
    try {
      control = new URL(svc.control, base)
    } catch {
      continue
    }
    // The control URL must stay on the router that answered discovery.
    if (!sameHost(control, loc)) continue
    return { controlUrl: control.toString(), serviceType: type }
  }
  return null
}

export async function findGateway(t: UpnpTransport, timeoutMs = 3000): Promise<Gateway | null> {
  const locations = [...new Set(await t.discover(timeoutMs))]
  for (const location of locations) {
    const loc = lanUrl(location)
    if (!loc) continue
    let xml: string
    try {
      xml = await t.get(location)
    } catch {
      continue
    }
    const svc = parseDescription(xml, location)
    if (!svc) continue
    let localAddress: string
    try {
      localAddress = await t.localAddress(loc.hostname)
    } catch {
      continue
    }
    if (!isLanIpv4(localAddress)) continue
    return { ...svc, localAddress }
  }
  return null
}

function envelope(serviceType: string, action: string, args: [string, string | number][]): string {
  const body = args.map(([k, v]) => `<${k}>${escapeXml(String(v))}</${k}>`).join('')
  return (
    '<?xml version="1.0"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<s:Body><u:${action} xmlns:u="${escapeXml(serviceType)}">${body}</u:${action}></s:Body>` +
    '</s:Envelope>'
  )
}

class SoapFault extends Error {
  constructor(readonly code: string) {
    super(`The router refused to open the port (error ${code}).`)
  }
}

async function call(
  t: UpnpTransport,
  gw: Gateway,
  action: string,
  args: [string, string | number][]
): Promise<string> {
  const res = await t.soap(
    gw.controlUrl,
    `${gw.serviceType}#${action}`,
    envelope(gw.serviceType, action, args)
  )
  if (res.status !== 200) throw new SoapFault(tag(res.body, 'errorCode') ?? String(res.status))
  return res.body
}

const failed = (fault: SoapFault): AppError => new AppError('UPNP_FAILED', fault.message)

async function soapCall(
  t: UpnpTransport,
  gw: Gateway,
  action: string,
  args: [string, string | number][]
): Promise<string> {
  try {
    return await call(t, gw, action, args)
  } catch (err) {
    throw err instanceof SoapFault ? failed(err) : err
  }
}

export async function externalIp(t: UpnpTransport, gw: Gateway): Promise<string | null> {
  let body: string
  try {
    body = await call(t, gw, 'GetExternalIPAddress', [])
  } catch (err) {
    if (err instanceof SoapFault) return null
    throw err
  }
  const ip = tag(body, 'NewExternalIPAddress')
  return ip && octets(ip) ? ip : null
}

/** Maps TCP `port` on the router to the same port on this PC. */
export async function addMapping(
  t: UpnpTransport,
  gw: Gateway,
  m: { port: number; description: string; leaseSeconds: number }
): Promise<void> {
  const args = (lease: number): [string, string | number][] => [
    ['NewRemoteHost', ''],
    ['NewExternalPort', m.port],
    ['NewProtocol', 'TCP'],
    ['NewInternalPort', m.port],
    ['NewInternalClient', gw.localAddress],
    ['NewEnabled', 1],
    ['NewPortMappingDescription', m.description],
    ['NewLeaseDuration', lease]
  ]
  try {
    await call(t, gw, 'AddPortMapping', args(m.leaseSeconds))
  } catch (err) {
    if (!(err instanceof SoapFault)) throw err
    if (err.code !== ERROR_ONLY_PERMANENT_LEASES || m.leaseSeconds === 0) throw failed(err)
    // Some routers only accept permanent mappings; cleanup removes leftovers on the next launch.
    await soapCall(t, gw, 'AddPortMapping', args(0))
  }
}

export async function deleteMapping(t: UpnpTransport, gw: Gateway, port: number): Promise<void> {
  await soapCall(t, gw, 'DeletePortMapping', [
    ['NewRemoteHost', ''],
    ['NewExternalPort', port],
    ['NewProtocol', 'TCP']
  ])
}

/** The router's TCP mappings (up to 64). */
export async function listMappings(t: UpnpTransport, gw: Gateway): Promise<UpnpMapping[]> {
  const out: UpnpMapping[] = []
  for (let i = 0; i < MAX_LIST_ENTRIES; i++) {
    let body: string
    try {
      body = await call(t, gw, 'GetGenericPortMappingEntry', [['NewPortMappingIndex', i]])
    } catch (err) {
      if (err instanceof SoapFault) break
      throw err
    }
    const port = Number(tag(body, 'NewExternalPort'))
    if ((tag(body, 'NewProtocol') ?? '').toUpperCase() !== 'TCP' || !Number.isInteger(port))
      continue
    out.push({
      port,
      description: tag(body, 'NewPortMappingDescription') ?? '',
      client: tag(body, 'NewInternalClient') ?? ''
    })
  }
  return out
}

async function reach(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch {
    throw new AppError('UPNP_FAILED', 'Could not reach the router.')
  }
}

/** Real transport: SSDP over UDP multicast and HTTP with fetch. */
export function createUpnpTransport(fetchImpl: typeof fetch = fetch): UpnpTransport {
  return {
    discover(timeoutMs) {
      return new Promise((resolve) => {
        const found = new Set<string>()
        const socket = createSocket({ type: 'udp4' })
        let done = false
        const finish = (): void => {
          if (done) return
          done = true
          clearTimeout(timer)
          try {
            socket.close()
          } catch {
            // already closed
          }
          resolve([...found])
        }
        const timer = setTimeout(finish, timeoutMs)
        socket.on('error', finish)
        socket.on('message', (msg) => {
          const m = /^location:\s*(\S+)\s*$/im.exec(msg.toString('utf8'))
          if (m) found.add(m[1])
        })
        socket.bind(0, () => {
          for (const st of SEARCH_TARGETS) {
            const packet = Buffer.from(
              'M-SEARCH * HTTP/1.1\r\n' +
                `HOST: ${SSDP_ADDRESS}:${SSDP_PORT}\r\n` +
                'MAN: "ssdp:discover"\r\n' +
                'MX: 2\r\n' +
                `ST: ${st}\r\n\r\n`
            )
            socket.send(packet, SSDP_PORT, SSDP_ADDRESS, () => {})
          }
        })
      })
    },
    async get(url) {
      const res = await reach(() =>
        fetchImpl(url, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) })
      )
      if (!res.ok) throw new AppError('UPNP_FAILED', `The router returned HTTP ${res.status}.`)
      return res.text()
    },
    async soap(url, action, body) {
      const res = await reach(() =>
        fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${action}"` },
          body,
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS)
        })
      )
      return { status: res.status, body: await res.text() }
    },
    localAddress(host) {
      return new Promise((resolve, reject) => {
        const socket = createSocket({ type: 'udp4' })
        socket.on('error', (err) => {
          socket.close()
          reject(err)
        })
        // Connecting a UDP socket sends nothing; it only picks the route and source address.
        socket.connect(SSDP_PORT, host, () => {
          const { address } = socket.address()
          socket.close()
          resolve(address)
        })
      })
    }
  }
}

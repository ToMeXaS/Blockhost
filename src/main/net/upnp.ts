import { createSocket, type Socket } from 'node:dgram'
import { AppError } from '../errors'
import { lanIps } from './ip'

export interface SsdpReply {
  location: string
  /** Source address of the UDP reply. */
  from: string
}

/** Network access used by the UPnP client; tests swap in a fake router. */
export interface UpnpTransport {
  /**
   * Sends the SSDP M-SEARCH and returns the LOCATION of each reply received within timeoutMs,
   * with the address that sent it.
   */
  discover(timeoutMs: number): Promise<SsdpReply[]>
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
/** Router descriptions and SOAP replies are small; anything bigger is refused. */
export const MAX_BODY_BYTES = 64 * 1024
export const MAX_LOCATIONS = 8
export const MAX_LIST_ENTRIES = 64
/** Every mapping Blockhost makes has a description starting with this. */
export const DESCRIPTION_PREFIX = 'Blockhost '
const ERROR_ONLY_PERMANENT_LEASES = '725'
const ERROR_NO_SUCH_ENTRY = '714'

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

/**
 * Addresses the internet can't reach: private, carrier-grade NAT (100.64/10), DS-Lite
 * (192.0.0/24), this-network (0/8), loopback, link-local and benchmarking (198.18/15).
 */
export function isSharedIpv4(ip: string): boolean {
  const o = octets(ip)
  if (!o) return false
  return (
    isLanIpv4(ip) ||
    (o[0] === 100 && o[1] >= 64 && o[1] <= 127) ||
    (o[0] === 192 && o[1] === 0 && o[2] === 0) ||
    o[0] === 0 ||
    o[0] === 127 ||
    (o[0] === 169 && o[1] === 254) ||
    (o[0] === 198 && (o[1] === 18 || o[1] === 19))
  )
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

/** Letters, digits, `-`, `.`, `:` and `_`. */
const isNameChar = (c: number): boolean =>
  (c >= 48 && c <= 58) ||
  (c >= 65 && c <= 90) ||
  (c >= 97 && c <= 122) ||
  c === 45 ||
  c === 46 ||
  c === 95

const TAG_END = new Set(['>', '/', ' ', '\t', '\n', '\r'])

/**
 * Raw contents of `<name>` elements (any namespace prefix, case-insensitive, not nested).
 * One forward scan with indexOf, so the time is linear in the input.
 */
export function elements(xml: string, name: string, limit = Infinity): string[] {
  const lower = xml.toLowerCase()
  const want = name.toLowerCase()
  const out: string[] = []
  let i = 0
  while (out.length < limit) {
    const lt = lower.indexOf('<', i)
    if (lt < 0) break
    let j = lt + 1
    while (j < lower.length && isNameChar(lower.charCodeAt(j))) j++
    i = j > lt + 1 ? j : lt + 1
    const full = lower.slice(lt + 1, j)
    if (full.slice(full.indexOf(':') + 1) !== want || !TAG_END.has(lower[j])) continue
    const gt = lower.indexOf('>', j)
    if (gt < 0) break
    if (lower[gt - 1] === '/') {
      out.push('')
      i = gt + 1
      continue
    }
    const close = `</${full}>`
    const end = lower.indexOf(close, gt + 1)
    if (end < 0) break
    out.push(xml.slice(gt + 1, end))
    i = end + close.length
  }
  return out
}

/** Text of the first `<name>` element, or null. */
function tag(xml: string, name: string): string | null {
  const [m] = elements(xml, name, 1)
  return m === undefined ? null : decodeXml(m.trim())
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
  for (const svc of elements(xml, 'service')) {
    const type = tag(svc, 'serviceType')
    const control = tag(svc, 'controlURL')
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
  const locations: URL[] = []
  for (const reply of await t.discover(timeoutMs)) {
    // Only the device that answered may describe itself, so a LAN host can't point us elsewhere.
    const url = lanUrl(reply.location)
    if (!url || url.hostname !== reply.from) continue
    if (locations.some((l) => l.href === url.href)) continue
    locations.push(url)
    if (locations.length >= MAX_LOCATIONS) break
  }
  for (const loc of locations) {
    let xml: string
    try {
      xml = await t.get(loc.href)
    } catch {
      continue
    }
    const svc = parseDescription(xml, loc.href)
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
  constructor(
    readonly code: string,
    /** False when the reply had no UPnP errorCode and `code` is the HTTP status. */
    readonly upnp: boolean
  ) {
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
  if (res.status !== 200) {
    const code = tag(res.body, 'errorCode')
    throw code ? new SoapFault(code, true) : new SoapFault(String(res.status), false)
  }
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

/** Returned by getMapping when the router doesn't implement the check. */
export const UNSUPPORTED = 'unsupported'

/** Invalid Action (401), Optional Action Not Implemented (602), or HTTP 404/501 without a UPnP error. */
function isUnsupported(fault: SoapFault): boolean {
  return fault.upnp
    ? fault.code === '401' || fault.code === '602'
    : fault.code === '404' || fault.code === '501'
}

/**
 * The router's TCP entry for `port`, null when there is none, or UNSUPPORTED when the router
 * can't answer (the caller then can't check ownership).
 */
export async function getMapping(
  t: UpnpTransport,
  gw: Gateway,
  port: number
): Promise<{ description: string; client: string } | null | typeof UNSUPPORTED> {
  let body: string
  try {
    body = await call(t, gw, 'GetSpecificPortMappingEntry', [
      ['NewRemoteHost', ''],
      ['NewExternalPort', port],
      ['NewProtocol', 'TCP']
    ])
  } catch (err) {
    if (err instanceof SoapFault && err.upnp && err.code === ERROR_NO_SUCH_ENTRY) return null
    if (err instanceof SoapFault && isUnsupported(err)) return UNSUPPORTED
    throw err instanceof SoapFault ? failed(err) : err
  }
  return {
    description: tag(body, 'NewPortMappingDescription') ?? '',
    client: tag(body, 'NewInternalClient') ?? ''
  }
}

/** True for an entry Blockhost made for this PC. */
export function isOurs(gw: Gateway, entry: { description: string; client: string }): boolean {
  return entry.description.startsWith(DESCRIPTION_PREFIX) && entry.client === gw.localAddress
}

export async function deleteMapping(t: UpnpTransport, gw: Gateway, port: number): Promise<void> {
  await soapCall(t, gw, 'DeletePortMapping', [
    ['NewRemoteHost', ''],
    ['NewExternalPort', port],
    ['NewProtocol', 'TCP']
  ])
}

/** The router's TCP mappings (up to 64; `onLimit` is called when there may be more). */
export async function listMappings(
  t: UpnpTransport,
  gw: Gateway,
  onLimit?: () => void
): Promise<UpnpMapping[]> {
  const out: UpnpMapping[] = []
  for (let i = 0; i < MAX_LIST_ENTRIES; i++) {
    let body: string
    try {
      body = await call(t, gw, 'GetGenericPortMappingEntry', [['NewPortMappingIndex', i]])
    } catch (err) {
      if (err instanceof SoapFault) return out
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
  onLimit?.()
  return out
}

async function reach(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch {
    throw new AppError('UPNP_FAILED', 'Could not reach the router.')
  }
}

const tooLarge = (): AppError =>
  new AppError('UPNP_FAILED', 'The router sent a reply that is too large.')

/** Reads the body as UTF-8, refusing anything over `max` bytes. */
export async function readCapped(res: Response, max = MAX_BODY_BYTES): Promise<string> {
  const declared = Number(res.headers.get('content-length'))
  if (declared > max) {
    await res.body?.cancel().catch(() => {})
    throw tooLarge()
  }
  if (!res.body) return ''
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>
    try {
      chunk = await reader.read()
    } catch {
      throw new AppError('UPNP_FAILED', 'Could not reach the router.')
    }
    if (chunk.done) break
    total += chunk.value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => {})
      throw tooLarge()
    }
    chunks.push(chunk.value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** The LOCATION header of an SSDP reply, or null. */
export function ssdpLocation(msg: string): string | null {
  const m = /^location:[ \t]*(\S+)[ \t]*$/im.exec(msg)
  return m ? m[1] : null
}

function searchPacket(st: string): Buffer {
  return Buffer.from(
    'M-SEARCH * HTTP/1.1\r\n' +
      `HOST: ${SSDP_ADDRESS}:${SSDP_PORT}\r\n` +
      'MAN: "ssdp:discover"\r\n' +
      'MX: 2\r\n' +
      `ST: ${st}\r\n\r\n`
  )
}

function closeQuietly(socket: Socket): void {
  try {
    socket.close()
  } catch {
    // already closed
  }
}

/** Real transport: SSDP over UDP multicast and HTTP with fetch. */
export function createUpnpTransport(
  fetchImpl: typeof fetch = fetch,
  localIps: () => string[] = () => lanIps()
): UpnpTransport {
  return {
    discover(timeoutMs) {
      return new Promise((resolve) => {
        const replies: SsdpReply[] = []
        const sockets: Socket[] = []
        // One socket per LAN interface, so Hyper-V, WSL or VPN adapters don't hide the router.
        const addresses = localIps()
        for (const address of addresses.length ? addresses : [undefined]) {
          const socket = createSocket({ type: 'udp4' })
          sockets.push(socket)
          socket.on('error', () => closeQuietly(socket))
          socket.on('message', (msg, rinfo) => {
            const location = ssdpLocation(msg.toString('utf8'))
            if (location) replies.push({ location, from: rinfo.address })
          })
          socket.bind({ port: 0, address }, () => {
            try {
              if (address) socket.setMulticastInterface(address)
              for (const st of SEARCH_TARGETS) {
                socket.send(searchPacket(st), SSDP_PORT, SSDP_ADDRESS, () => {})
              }
            } catch {
              // This interface can't multicast; the others still search.
            }
          })
        }
        setTimeout(() => {
          for (const socket of sockets) closeQuietly(socket)
          resolve(replies)
        }, timeoutMs)
      })
    },
    async get(url) {
      const res = await reach(() =>
        fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) })
      )
      if (!res.ok) {
        await res.body?.cancel().catch(() => {})
        throw new AppError('UPNP_FAILED', `The router returned HTTP ${res.status}.`)
      }
      return readCapped(res)
    },
    async soap(url, action, body) {
      const res = await reach(() =>
        fetchImpl(url, {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${action}"` },
          body,
          signal: AbortSignal.timeout(HTTP_TIMEOUT_MS)
        })
      )
      return { status: res.status, body: await readCapped(res) }
    },
    localAddress(host) {
      return new Promise((resolve, reject) => {
        const socket = createSocket({ type: 'udp4' })
        const fail = (err: unknown): void => {
          closeQuietly(socket)
          reject(err instanceof Error ? err : new Error(String(err)))
        }
        socket.on('error', fail)
        // Connecting a UDP socket sends nothing; it only picks the route and source address.
        socket.connect(SSDP_PORT, host, (err?: Error | null) => {
          if (err) return fail(err)
          try {
            const { address } = socket.address()
            closeQuietly(socket)
            resolve(address)
          } catch (e) {
            fail(e)
          }
        })
      })
    }
  }
}

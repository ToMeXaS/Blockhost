import type {
  ServerRecord,
  ServerStatus,
  ServerStatusEvent,
  UpnpState,
  UpnpStatus
} from '../../shared/types'
import type { ServerStore } from '../servers/store'
import {
  addMapping,
  deleteMapping,
  DESCRIPTION_PREFIX,
  externalIp,
  findGateway,
  getMapping,
  isOurs,
  isSharedIpv4,
  listMappings,
  MAX_LIST_ENTRIES,
  UNSUPPORTED,
  type Gateway,
  type UpnpTransport
} from './upnp'

export { DESCRIPTION_PREFIX }

export const UPNP_LEASE_SECONDS = 3600
export const UPNP_RENEW_MS = 30 * 60_000
export const GATEWAY_CACHE_MS = 10 * 60_000
export const NO_ROUTER_MESSAGE = "Your router doesn't allow automatic port opening."
export const CGNAT_MESSAGE =
  "Your internet provider shares your IP address (CGNAT), so ports can't be opened."
export const DOUBLE_NAT_MESSAGE =
  "Your connection goes through another router or a VPN, so ports opened here can't be reached from the internet."
export const portTakenMessage = (port: number): string =>
  `Port ${port} is already forwarded on your router to something else.`
export const PORT_CHANGED_MESSAGE = 'Restart the server to open the new port.'

/** Router entry description; the id prefix lets cleanup recognise our own mappings. */
export function mappingDescription(rec: Pick<ServerRecord, 'id' | 'name'>): string {
  const name = rec.name
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32)
    .trim()
  return `${DESCRIPTION_PREFIX}${name} (${rec.id.slice(0, 8)})`
}

export interface UpnpServiceDeps {
  transport: UpnpTransport
  store: Pick<ServerStore, 'get' | 'list' | 'update'>
  status: (id: string) => ServerStatus
  publicIp: () => Promise<string | null>
  emit: (status: UpnpStatus) => void
  log?: (message: string) => void
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

interface Entry {
  state: Exclude<UpnpState, 'off'>
  address?: string
  message?: string
  /** The port being opened or held open. */
  port?: number
  /** Set only once the router accepted our mapping; only these ports are ever deleted. */
  mapped?: { port: number; gw: Gateway }
  renew?: unknown
  /** The port changed while running; wait for the next start before opening the new one. */
  portChanged?: boolean
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const CLOSING: ReadonlySet<ServerStatus> = new Set(['stopping', 'stopped', 'crashed'])

export class UpnpService {
  private readonly deps: UpnpServiceDeps
  private readonly now: () => number
  private readonly setTimer: (fn: () => void, ms: number) => unknown
  private readonly clearTimer: (handle: unknown) => void
  private readonly entries = new Map<string, Entry>()
  private readonly queues = new Map<string, Promise<void>>()
  private gw: { value: Gateway; at: number } | undefined
  private gwLookup: Promise<Gateway | null> | undefined
  private disposing: Promise<void> | undefined
  private loggedListLimit = false

  constructor(deps: UpnpServiceDeps) {
    this.deps = deps
    this.now = deps.now ?? Date.now
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))
  }

  status(id: string): UpnpStatus {
    const rec = this.deps.store.get(id)
    if (!rec.upnp) return { serverId: id, state: 'off' }
    const e = this.entries.get(id)
    if (!e) return { serverId: id, state: 'waiting' }
    return {
      serverId: id,
      state: e.state,
      ...(e.state === 'open' && e.address ? { address: e.address } : {}),
      ...(e.message ? { message: e.message } : {})
    }
  }

  onServerStatus(event: ServerStatusEvent): void {
    if (this.disposing) return
    const id = event.serverId
    if (event.status === 'running' || CLOSING.has(event.status)) {
      void this.chain(id, () => this.apply(id))
    }
  }

  /** Applies a saved patch: the toggle at once, a new port from the next start. */
  onServerUpdated(before: ServerRecord, after: ServerRecord): void {
    if (this.disposing) return
    const id = after.id
    if (after.upnp && before.port !== after.port) {
      // The running server still listens on the old port, so even a patch that also turns
      // UPnP on waits for the next start.
      void this.chain(id, async () => {
        if (this.deps.status(id) !== 'running') return this.apply(id)
        await this.close(id, false)
        this.entries.set(id, { state: 'waiting', message: PORT_CHANGED_MESSAGE, portChanged: true })
        this.emitFor(id)
      })
    } else if (!!before.upnp !== !!after.upnp) {
      void this.chain(id, () => this.apply(id))
    }
  }

  async setEnabled(id: string, on: boolean): Promise<UpnpStatus> {
    await this.deps.store.update(id, { upnp: on })
    await this.chain(id, () => this.apply(id))
    return this.status(id)
  }

  async retry(id: string): Promise<UpnpStatus> {
    this.deps.store.get(id)
    this.gw = undefined
    await this.chain(id, async () => {
      const e = this.entries.get(id)
      if (e && e.state !== 'open' && !e.portChanged) {
        await this.close(id, false)
      }
      await this.apply(id)
    })
    return this.status(id)
  }

  onServerRemoved(rec: ServerRecord): void {
    void this.chain(rec.id, () => this.close(rec.id, false)).finally(() =>
      this.queues.delete(rec.id)
    )
  }

  /** Deletes our mappings left on the router by a crash or kill of Blockhost. */
  async cleanupStale(): Promise<void> {
    // No discovery traffic at all unless someone uses UPnP.
    if (!this.deps.store.list().some((r) => r.upnp === true)) return
    const gw = await this.gateway()
    if (!gw) return
    const t = this.deps.transport
    const mappings = await listMappings(t, gw, () => {
      if (this.loggedListLimit) return
      this.loggedListLimit = true
      this.log(
        `the router lists over ${MAX_LIST_ENTRIES} port mappings; only the first were checked`
      )
    })
    for (const m of mappings) {
      if (!m.description.startsWith(DESCRIPTION_PREFIX) || m.client !== gw.localAddress) continue
      if (this.inUse(m.port)) continue
      try {
        await deleteMapping(t, gw, m.port)
      } catch (err) {
        this.log(`could not remove stale UPnP mapping ${m.port}: ${messageOf(err)}`)
      }
    }
  }

  /** Closes every open port; await on quit (with a time cap). */
  dispose(): Promise<void> {
    this.disposing ??= (async () => {
      for (const e of this.entries.values()) this.stopRenew(e)
      const ids = new Set([...this.entries.keys(), ...this.queues.keys()])
      await Promise.all([...ids].map((id) => this.chain(id, () => this.close(id, false))))
    })()
    return this.disposing
  }

  private chain(id: string, fn: () => Promise<void>): Promise<void> {
    const run = (this.queues.get(id) ?? Promise.resolve()).then(fn)
    this.queues.set(
      id,
      run.catch((err) => this.log(`UPnP failed: ${messageOf(err)}`))
    )
    return run
  }

  private log(message: string): void {
    ;(this.deps.log ?? console.warn)(`Blockhost: ${message}`)
  }

  private record(id: string): ServerRecord | undefined {
    return this.deps.store.list().find((r) => r.id === id)
  }

  private inUse(port: number): boolean {
    for (const e of this.entries.values()) {
      if (e.port === port || e.mapped?.port === port) return true
    }
    return false
  }

  private async apply(id: string): Promise<void> {
    const rec = this.record(id)
    if (!rec) return
    if (!this.disposing && rec.upnp && this.deps.status(id) === 'running') await this.open(rec)
    else await this.close(id, true)
  }

  private async gateway(): Promise<Gateway | null> {
    if (this.gw && this.now() - this.gw.at < GATEWAY_CACHE_MS) return this.gw.value
    this.gwLookup ??= findGateway(this.deps.transport)
      .then((value) => {
        if (value) this.gw = { value, at: this.now() }
        return value
      })
      .finally(() => {
        this.gwLookup = undefined
      })
    return this.gwLookup
  }

  private async open(rec: ServerRecord): Promise<void> {
    const id = rec.id
    const existing = this.entries.get(id)
    if (existing?.portChanged) return
    if (existing?.state === 'open' && existing.mapped?.port === rec.port) return
    if (existing) await this.close(id, false)

    const entry: Entry = { state: 'opening', port: rec.port }
    this.entries.set(id, entry)
    this.emitFor(id)
    const t = this.deps.transport
    try {
      const gw = await this.gateway()
      if (!gw) return this.settle(id, entry, { state: 'no-router', message: NO_ROUTER_MESSAGE })
      const [ext, pub] = await Promise.all([externalIp(t, gw), this.deps.publicIp()])
      // A private router address, or one that differs from what the internet sees, means
      // another NAT sits in front of this router: a mapping here can't be reached.
      if (ext && isSharedIpv4(ext)) {
        return this.settle(id, entry, { state: 'cgnat', message: CGNAT_MESSAGE })
      }
      if (ext && pub && pub !== ext) {
        return this.settle(id, entry, { state: 'cgnat', message: DOUBLE_NAT_MESSAGE })
      }
      if (this.disposing || this.entries.get(id) !== entry) return
      if (await this.takenByOther(gw, rec.port)) {
        return this.settle(id, entry, { state: 'error', message: portTakenMessage(rec.port) })
      }
      if (this.disposing || this.entries.get(id) !== entry) return
      await addMapping(t, gw, {
        port: rec.port,
        description: mappingDescription(rec),
        leaseSeconds: UPNP_LEASE_SECONDS
      })
      entry.mapped = { port: rec.port, gw }
      if (this.disposing) return
      const host = pub ?? ext
      this.settle(id, entry, {
        state: 'open',
        ...(host ? { address: `${host}:${rec.port}` } : {})
      })
      this.scheduleRenew(id, entry)
    } catch (err) {
      this.gw = undefined
      this.settle(id, entry, { state: 'error', message: messageOf(err) })
    }
  }

  private settle(
    id: string,
    entry: Entry,
    next: { state: Entry['state']; address?: string; message?: string }
  ): void {
    entry.state = next.state
    entry.address = next.address
    entry.message = next.message
    if (!entry.mapped) entry.port = undefined
    this.emitFor(id)
  }

  private scheduleRenew(id: string, entry: Entry): void {
    entry.renew = this.setTimer(() => {
      entry.renew = undefined
      void this.chain(id, () => this.renew(id, entry))
    }, UPNP_RENEW_MS)
  }

  private async renew(id: string, entry: Entry): Promise<void> {
    if (this.disposing || this.entries.get(id) !== entry || !entry.mapped) return
    const rec = this.record(id)
    if (!rec) return
    try {
      if (await this.takenByOther(entry.mapped.gw, entry.mapped.port)) {
        // Someone else owns the port now; it must never be renewed or deleted by us.
        const port = entry.mapped.port
        entry.mapped = undefined
        entry.port = undefined
        this.settle(id, entry, { state: 'error', message: portTakenMessage(port) })
        return
      }
      await addMapping(this.deps.transport, entry.mapped.gw, {
        port: entry.mapped.port,
        description: mappingDescription(rec),
        leaseSeconds: UPNP_LEASE_SECONDS
      })
      if (entry.state !== 'open') {
        entry.state = 'open'
        entry.message = undefined
        this.emitFor(id)
      }
    } catch (err) {
      entry.state = 'error'
      entry.message = messageOf(err)
      this.emitFor(id)
    }
    // Keep trying while the server runs; a later success reopens it.
    this.scheduleRenew(id, entry)
  }

  private stopRenew(entry: Entry): void {
    if (entry.renew === undefined) return
    this.clearTimer(entry.renew)
    entry.renew = undefined
  }

  /** Best effort: removes our mapping, forgets the entry and optionally reports the state. */
  private async close(id: string, emit: boolean): Promise<void> {
    const e = this.entries.get(id)
    if (e) {
      this.stopRenew(e)
      this.entries.delete(id)
      if (e.mapped) {
        const { gw, port } = e.mapped
        try {
          // Re-check first: the entry may have expired and been taken by another device.
          // When the router can't check, the port is still one we mapped this session.
          const current = await getMapping(this.deps.transport, gw, port)
          if (current === UNSUPPORTED || (current && isOurs(gw, current))) {
            await deleteMapping(this.deps.transport, gw, port)
          }
        } catch (err) {
          this.log(`could not close UPnP port ${e.mapped.port}: ${messageOf(err)}`)
        }
      }
    }
    if (emit) this.emitFor(id)
  }

  /**
   * True when the router forwards `port` to something other than Blockhost on this PC.
   * Routers that can't answer are trusted to refuse a conflicting AddPortMapping (718).
   */
  private async takenByOther(gw: Gateway, port: number): Promise<boolean> {
    const current = await getMapping(this.deps.transport, gw, port)
    return current !== null && current !== UNSUPPORTED && !isOurs(gw, current)
  }

  private emitFor(id: string): void {
    if (this.disposing || !this.record(id)) return
    this.deps.emit(this.status(id))
  }
}

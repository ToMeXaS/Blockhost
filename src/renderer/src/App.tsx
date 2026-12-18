import { useEffect, useRef, useState } from 'react'
import { AppShell } from './components/AppShell'
import { useToast } from './components/Toaster'
import { ErrorText, pageClass } from './components/ui'
import { useContentUpdates } from './hooks/useContentUpdates'
import { useOnlinePlayers } from './hooks/useOnlinePlayers'
import { useServers } from './hooks/useServers'
import { api } from './lib/api'
import { resolveSection, type Section } from './lib/routes'
import {
  cycleServer,
  LAST_SERVER_STORAGE_KEY,
  landingServer,
  serverAfterRemoval
} from './lib/serverNav'
import { NewServerWizard } from './pages/NewServerWizard'
import { ServerPage } from './pages/ServerPage'

type Route = { name: 'start' } | { name: 'new' } | { name: 'server'; id: string; section: Section }

/** Where the removed server tabs were stored; cleared on startup. */
const OLD_TABS_STORAGE_KEY = 'blockhost.openTabs'

/** True when keys typed at `target` belong to a text field. */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
}

function readLastServer(): string | null {
  try {
    return localStorage.getItem(LAST_SERVER_STORAGE_KEY)
  } catch {
    return null
  }
}

export default function App() {
  const { servers, loaded, error, refresh } = useServers()
  const toast = useToast()
  const [route, setRoute] = useState<Route>({ name: 'start' })
  const [offline, setOffline] = useState(false)
  const lastSection = useRef(new Map<string, Section>())

  useEffect(() => {
    try {
      localStorage.removeItem(OLD_TABS_STORAGE_KEY)
    } catch {
      // Storage unavailable: nothing to clean up.
    }
  }, [])

  useEffect(() => api.on('net:offline', () => setOffline(true)), [])

  const serversRef = useRef(servers)
  serversRef.current = servers
  useEffect(
    () =>
      api.on('server:autoRestart', (e) => {
        const name = serversRef.current.find((s) => s.id === e.serverId)?.name ?? 'A server'
        if (e.gaveUp)
          toast.error(`${name} crashed ${3 + 1} times in 10 minutes. Auto-restart stopped.`)
        else if (e.error) toast.error(`${name}: auto-restart failed. ${e.error}`)
      }),
    [toast]
  )
  const openServerRef = useRef<(id: string) => void>(() => {})
  useEffect(() => api.on('app:openServer', (e) => openServerRef.current(e.serverId)), [])
  useEffect(
    () =>
      api.on('server:autoStartFailed', (e) => {
        const name = serversRef.current.find((s) => s.id === e.serverId)?.name ?? 'A server'
        toast.error(`${name} didn't start: ${e.message}`)
      }),
    [toast]
  )

  const current = route.name === 'server' ? servers.find((s) => s.id === route.id) : undefined
  const online = useOnlinePlayers(current?.id, current?.status)
  const contentUpdates = useContentUpdates(current?.id ?? null)
  const activeId = route.name === 'server' ? route.id : null

  const goNew = () => setRoute({ name: 'new' })
  const openServer = (id: string) => {
    const server = servers.find((s) => s.id === id)
    const remembered = lastSection.current.get(id)
    const section = server ? resolveSection(server.type, remembered) : 'overview'
    setRoute({ name: 'server', id, section })
  }
  openServerRef.current = openServer
  /** Opens `id`, or the New server wizard when there is no server to open. */
  const openOrNew = (id: string | null) => (id === null ? goNew() : openServerRef.current(id))
  /** Opens the last used server; asks for a fresh list so a server just deleted is skipped. */
  const goLanding = async () => {
    const ids = await api
      .listServers()
      .then((list) => list.map((s) => s.id))
      .catch(() => serversRef.current.map((s) => s.id))
    openOrNew(landingServer(ids, readLastServer()))
  }
  const setSection = (section: Section) => {
    if (route.name !== 'server') return
    lastSection.current.set(route.id, section)
    setRoute({ ...route, section })
  }

  useEffect(() => {
    if (activeId === null) return
    try {
      localStorage.setItem(LAST_SERVER_STORAGE_KEY, activeId)
    } catch {
      // Storage unavailable: the first server opens next time instead.
    }
  }, [activeId])

  // Land on a server once the list arrives, and move on when the open one disappears.
  const routeRef = useRef(route)
  routeRef.current = route
  const previousIds = useRef<string[]>([])
  useEffect(() => {
    if (!loaded || error) return
    const ids = servers.map((s) => s.id)
    const before = previousIds.current
    previousIds.current = ids
    const r = routeRef.current
    if (r.name === 'start') openOrNew(landingServer(ids, readLastServer()))
    else if (r.name === 'server' && before.includes(r.id) && !ids.includes(r.id))
      openOrNew(serverAfterRemoval(before, ids, r.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on list changes only
  }, [loaded, error, servers])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.key !== 'Tab') return
      if (document.querySelector('[aria-modal="true"]') || isTypingTarget(e.target)) return
      e.preventDefault()
      const next = cycleServer(
        servers.map((s) => s.id),
        activeId,
        e.shiftKey ? -1 : 1
      )
      if (next) openServer(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <AppShell
      active={route.name}
      servers={servers}
      current={current}
      section={route.name === 'server' ? route.section : undefined}
      offline={offline}
      onSection={setSection}
      onOpenServer={openServer}
      onHome={() => void goLanding()}
      onNewServer={goNew}
    >
      {error && (
        <div className={`${pageClass} pb-0`}>
          <ErrorText>{error}</ErrorText>
        </div>
      )}
      {route.name === 'new' && (
        <div className="min-h-0 flex-1 overflow-auto">
          <NewServerWizard
            servers={servers}
            onCancel={() => void goLanding()}
            onCreated={() => void refresh()}
            onOpen={openServer}
          />
        </div>
      )}
      {route.name === 'server' &&
        (current ? (
          <ServerPage
            key={current.id}
            server={current}
            section={route.section}
            online={online}
            contentUpdates={contentUpdates}
            onSection={setSection}
            onChanged={() => void refresh()}
            onDeleted={() => void refresh()}
          />
        ) : (
          <p className={`${pageClass} text-muted`}>This server no longer exists.</p>
        ))}
    </AppShell>
  )
}

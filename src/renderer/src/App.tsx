import { useEffect, useRef, useState } from 'react'
import { AppShell } from './components/AppShell'
import { ServerTabs } from './components/ServerTabs'
import { useToast } from './components/Toaster'
import { ErrorText, pageClass } from './components/ui'
import { useContentUpdates } from './hooks/useContentUpdates'
import { useOnlinePlayers } from './hooks/useOnlinePlayers'
import { useServers } from './hooks/useServers'
import { api } from './lib/api'
import { closeTab, cycleTab, openTab, parseTabs, pruneTabs, TABS_STORAGE_KEY } from './lib/tabs'
import { resolveSection, type Section } from './lib/routes'
import { ImportServer } from './pages/ImportServer'
import { NewServerWizard } from './pages/NewServerWizard'
import { ServerList } from './pages/ServerList'
import { ServerPage } from './pages/ServerPage'

type Route =
  | { name: 'list' }
  | { name: 'new' }
  | { name: 'import' }
  | { name: 'server'; id: string; section: Section }

export default function App() {
  const { servers, loaded, error, refresh } = useServers()
  const toast = useToast()
  const [route, setRoute] = useState<Route>({ name: 'list' })
  const [offline, setOffline] = useState(false)
  const lastSection = useRef(new Map<string, Section>())
  const [tabs, setTabs] = useState<string[]>(() => {
    try {
      return parseTabs(localStorage.getItem(TABS_STORAGE_KEY))
    } catch {
      return []
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(tabs))
    } catch {
      // Storage unavailable: tabs just aren't restored next time.
    }
  }, [tabs])

  useEffect(() => {
    if (!loaded || error) return
    setTabs((t) => {
      const kept = pruneTabs(
        t,
        servers.map((s) => s.id)
      )
      return kept.length === t.length ? t : kept
    })
  }, [loaded, error, servers])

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

  const current = route.name === 'server' ? servers.find((s) => s.id === route.id) : undefined
  const online = useOnlinePlayers(current?.id, current?.status)
  const contentUpdates = useContentUpdates(current?.id ?? null)

  const goList = () => setRoute({ name: 'list' })
  const goNew = () => setRoute({ name: 'new' })
  const goImport = () => setRoute({ name: 'import' })
  const openServer = (id: string) => {
    setTabs((t) => openTab(t, id))
    const server = servers.find((s) => s.id === id)
    const remembered = lastSection.current.get(id)
    const section = server ? resolveSection(server.type, remembered) : 'overview'
    setRoute({ name: 'server', id, section })
  }
  const setSection = (section: Section) => {
    if (route.name !== 'server') return
    lastSection.current.set(route.id, section)
    setRoute({ ...route, section })
  }
  const activeId = route.name === 'server' ? route.id : null

  const closeServerTab = (id: string) => {
    const { tabs: rest, next } = closeTab(tabs, id, activeId)
    setTabs(rest)
    if (next === null) goList()
    else if (next !== undefined) openServer(next)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.key !== 'Tab') return
      e.preventDefault()
      const next = cycleTab(tabs, activeId, e.shiftKey ? -1 : 1)
      if (next) openServer(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <AppShell
      active={route.name}
      current={current}
      section={route.name === 'server' ? route.section : undefined}
      offline={offline}
      onSection={setSection}
      onAllServers={goList}
      onNewServer={goNew}
      onImportServer={goImport}
    >
      <ServerTabs
        tabs={tabs}
        servers={servers}
        activeId={activeId}
        onSelect={openServer}
        onClose={closeServerTab}
        onAllServers={goList}
      />
      {error && (
        <div className={`${pageClass} pb-0`}>
          <ErrorText>{error}</ErrorText>
        </div>
      )}
      {route.name === 'list' && (
        <div className="min-h-0 flex-1 overflow-auto">
          <ServerList
            servers={servers}
            loaded={loaded}
            onOpen={openServer}
            onNew={goNew}
            onImport={goImport}
          />
        </div>
      )}
      {route.name === 'new' && (
        <div className="min-h-0 flex-1 overflow-auto">
          <NewServerWizard
            servers={servers}
            onCancel={goList}
            onCreated={() => void refresh()}
            onOpen={openServer}
          />
        </div>
      )}
      {route.name === 'import' && (
        <div className="min-h-0 flex-1 overflow-auto">
          <ImportServer
            servers={servers}
            onCancel={goList}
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
            onAllServers={goList}
            onChanged={() => void refresh()}
            onDeleted={() => {
              void refresh()
              goList()
            }}
          />
        ) : (
          <p className={`${pageClass} text-muted`}>This server no longer exists.</p>
        ))}
    </AppShell>
  )
}

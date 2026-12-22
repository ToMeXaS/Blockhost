import { useEffect, useRef, type ReactNode } from 'react'
import type { ServerView } from '../../../shared/types'
import { serverDot, serverStatusText } from '../lib/format'
import { sectionsFor, type Section } from '../lib/routes'
import { DiskUsagePanel } from './DiskUsagePanel'
import {
  BackupsIcon,
  ConnectIcon,
  ConsoleIcon,
  CubeIcon,
  DashboardIcon,
  DatabaseIcon,
  Logo,
  PlusIcon,
  PropertiesIcon,
  SettingsIcon
} from './icons'
import { ServerIcon } from './ServerIcon'
import { UpdateCard, UpdateReadyButton } from './UpdateCard'

const SECTION_ICONS: Record<Section, ReactNode> = {
  overview: <DashboardIcon />,
  console: <ConsoleIcon />,
  content: <CubeIcon />,
  properties: <PropertiesIcon />,
  backups: <BackupsIcon />,
  databases: <DatabaseIcon />,
  connect: <ConnectIcon />,
  settings: <SettingsIcon />
}

interface Props {
  active: 'start' | 'new' | 'server'
  servers: ServerView[]
  current?: ServerView
  section?: Section
  /** Plugin or mod updates available for the open server. */
  contentUpdates: number
  offline: boolean
  onSection: (section: Section) => void
  onOpenServer: (id: string) => void
  onHome: () => void
  onNewServer: () => void
  children: ReactNode
}

function NavItem({
  icon,
  label,
  active,
  updates = 0,
  onClick
}: {
  icon: ReactNode
  label: string
  active: boolean
  updates?: number
  onClick: () => void
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={
        updates > 0 ? `${label}, ${updates} ${updates === 1 ? 'update' : 'updates'}` : label
      }
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={`flex min-h-9 w-full items-center gap-3 rounded-btn px-3 text-sm font-medium transition-colors ${
        active ? 'bg-nav-active text-accent' : 'text-nav hover:bg-panel hover:text-text'
      }`}
    >
      <span className="relative h-[18px] w-[18px] shrink-0 [&>svg]:h-full [&>svg]:w-full">
        {icon}
        {updates > 0 && (
          <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-accent ring-2 ring-sidebar min-[1000px]:hidden" />
        )}
      </span>
      <span className="hidden flex-1 truncate text-left min-[1000px]:inline">{label}</span>
      {updates > 0 && (
        <span className="hidden rounded-sm bg-accent px-1.5 font-mono text-[11px] text-accent-ink min-[1000px]:inline">
          {updates}
        </span>
      )}
    </button>
  )
}

function ServerNavItem({
  server,
  active,
  onClick
}: {
  server: ServerView
  active: boolean
  onClick: () => void
}) {
  const label = `${server.name} — ${serverStatusText(server)}`
  const dot = serverDot(server)
  const ref = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <button
      ref={ref}
      type="button"
      title={label}
      aria-label={label}
      aria-current={active ? 'true' : undefined}
      onClick={onClick}
      className={`flex min-h-9 w-full items-center gap-3 rounded-btn px-3 text-sm font-medium transition-colors ${
        active ? 'bg-nav-active text-accent' : 'text-nav hover:bg-panel hover:text-text'
      }`}
    >
      <span className="relative shrink-0">
        <ServerIcon serverId={server.id} size={18} />
        <span
          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 min-[1000px]:hidden ${active ? 'ring-nav-active' : 'ring-sidebar'} ${dot}`}
        />
      </span>
      <span className="hidden flex-1 truncate text-left min-[1000px]:inline">{server.name}</span>
      <span className={`hidden h-2 w-2 shrink-0 rounded-full min-[1000px]:block ${dot}`} />
    </button>
  )
}

function NavGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <p className="hidden truncate px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-faint min-[1000px]:block">
        {title}
      </p>
      {children}
    </div>
  )
}

export function AppShell({
  active,
  servers,
  current,
  section,
  contentUpdates,
  offline,
  onSection,
  onOpenServer,
  onHome,
  onNewServer,
  children
}: Props) {
  return (
    <div className="flex h-screen bg-bg text-text">
      <aside className="flex w-16 shrink-0 flex-col bg-sidebar min-[1000px]:w-[248px]">
        <button
          type="button"
          onClick={onHome}
          className="flex h-16 shrink-0 items-center gap-3 px-3 min-[1000px]:px-5"
          title="Blockhost"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-btn bg-panel">
            <Logo className="h-5 w-5" />
          </span>
          <span className="hidden text-left leading-tight min-[1000px]:block">
            <span className="block text-[15px] font-bold tracking-tight">Blockhost</span>
            <span className="block text-xs text-muted">Admin panel</span>
          </span>
        </button>

        <nav
          aria-label="Navigation"
          className="mt-1 flex flex-1 flex-col gap-4 overflow-y-auto px-3"
        >
          <NavGroup title="Servers">
            <div className="max-h-[35vh] space-y-0.5 overflow-y-auto">
              {servers.map((s) => (
                <ServerNavItem
                  key={s.id}
                  server={s}
                  active={s.id === current?.id}
                  onClick={() => onOpenServer(s.id)}
                />
              ))}
            </div>
            <NavItem
              icon={<PlusIcon />}
              label="New server"
              active={active === 'new'}
              onClick={onNewServer}
            />
          </NavGroup>
          {current && section && (
            <NavGroup title={current.name}>
              {sectionsFor(current.type).map((s) => (
                <NavItem
                  key={s.id}
                  icon={SECTION_ICONS[s.id]}
                  label={s.label}
                  active={section === s.id}
                  updates={s.id === 'content' ? contentUpdates : 0}
                  onClick={() => onSection(s.id)}
                />
              ))}
            </NavGroup>
          )}
        </nav>

        <div className="hidden space-y-2 p-3 min-[1000px]:block">
          {current && <DiskUsagePanel server={current} />}
          <UpdateCard />
        </div>
        <div className="p-3 min-[1000px]:hidden">
          <UpdateReadyButton />
        </div>
      </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {offline && (
          <div className="border-b border-warn-border bg-warn-bg px-8 py-1.5 text-[13px] text-warn">
            You seem to be offline. Version lists may be out of date.
          </div>
        )}
        {children}
      </main>
    </div>
  )
}

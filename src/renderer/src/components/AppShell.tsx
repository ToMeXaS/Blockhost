import { useEffect, useRef, type ReactNode } from 'react'
import type { ServerView } from '../../../shared/types'
import { serverDot, serverStatusText } from '../lib/format'
import { sectionsFor, type Section } from '../lib/routes'
import { DiskFree, DiskWarnings } from './DiskUsagePanel'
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
import { StatusMark } from './ui'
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

/** Grey for the selected row, so blue is left for things you can do. */
const navClass = (active: boolean): string =>
  `flex min-h-8 w-full items-center justify-center gap-2.5 rounded-btn px-2 text-sm transition-colors min-[1000px]:justify-start ${
    active ? 'bg-nav-active font-medium text-text' : 'text-nav hover:bg-panel hover:text-text'
  }`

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
      className={navClass(active)}
    >
      <span className="relative h-[18px] w-[18px] shrink-0 min-[1000px]:h-4 min-[1000px]:w-4 [&>svg]:h-full [&>svg]:w-full">
        {icon}
        {updates > 0 && (
          <span className="absolute -right-1 -top-1 h-2 w-2 bg-mark ring-2 ring-sidebar min-[1000px]:hidden" />
        )}
      </span>
      <span className="hidden flex-1 truncate text-left min-[1000px]:inline">{label}</span>
      {updates > 0 && (
        <span className="hidden rounded-sm bg-accent px-1.5 text-xs leading-[18px] text-accent-ink min-[1000px]:inline">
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
      className={navClass(active)}
    >
      <span className="relative shrink-0 min-[1000px]:hidden">
        <ServerIcon serverId={server.id} size={20} />
        {/* The backing keeps a hollow mark readable on top of the icon. */}
        <span
          className={`absolute -bottom-0.5 -right-0.5 bg-sidebar ring-2 ${active ? 'ring-nav-active' : 'ring-sidebar'}`}
        >
          <StatusMark className={`block ${dot}`} />
        </span>
      </span>
      <StatusMark className={`hidden min-[1000px]:block ${dot}`} />
      <span className="hidden flex-1 truncate text-left min-[1000px]:inline">{server.name}</span>
    </button>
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
      <aside className="flex w-16 shrink-0 flex-col border-r border-border bg-sidebar min-[1000px]:w-[200px]">
        <button
          type="button"
          onClick={onHome}
          className="mx-2 mt-2 flex h-10 shrink-0 items-center justify-center gap-2.5 rounded-btn px-2 min-[1000px]:justify-start"
          title="Blockhost"
        >
          <Logo className="h-5 w-5 shrink-0" />
          <span className="hidden font-semibold min-[1000px]:inline">Blockhost</span>
        </button>

        <nav
          aria-label="Navigation"
          className="mt-1 flex flex-1 flex-col overflow-y-auto px-2 pb-2 pt-0.5"
        >
          <div className="max-h-[35vh] shrink-0 space-y-0.5 overflow-y-auto">
            {servers.map((s) => (
              <ServerNavItem
                key={s.id}
                server={s}
                active={s.id === current?.id}
                onClick={() => onOpenServer(s.id)}
              />
            ))}
          </div>
          <div className="mt-0.5">
            <NavItem
              icon={<PlusIcon />}
              label="New server"
              active={active === 'new'}
              onClick={onNewServer}
            />
          </div>
          {current && section && (
            <div className="mt-2.5 space-y-0.5 border-t border-border-soft pt-2.5">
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
            </div>
          )}
        </nav>

        <div className="hidden space-y-2 px-4 pb-3 pt-1 text-[13px] min-[1000px]:block">
          {current && <DiskWarnings server={current} />}
          <UpdateCard aside={current && <DiskFree server={current} />} />
        </div>
        <div className="p-3 min-[1000px]:hidden">
          <UpdateReadyButton />
        </div>
      </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {offline && (
          <div className="border-b border-warn-border bg-warn-bg px-5 py-1.5 text-[13px] text-warn">
            You seem to be offline. Version lists may be out of date.
          </div>
        )}
        {children}
      </main>
    </div>
  )
}

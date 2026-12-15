import type { ReactNode } from 'react'
import type { ServerView } from '../../../shared/types'
import { sidebarSectionsFor, type Section } from '../lib/routes'
import { DiskUsagePanel } from './DiskUsagePanel'
import {
  BackupsIcon,
  ConnectIcon,
  ImportIcon,
  Logo,
  PlusIcon,
  ServersIcon,
  SettingsIcon
} from './icons'
import { UpdateCard, UpdateReadyButton } from './UpdateCard'

const SECTION_ICONS: Partial<Record<Section, ReactNode>> = {
  backups: <BackupsIcon />,
  connect: <ConnectIcon />,
  settings: <SettingsIcon />
}

interface Props {
  active: 'list' | 'new' | 'import' | 'server'
  current?: ServerView
  section?: Section
  offline: boolean
  onSection: (section: Section) => void
  onAllServers: () => void
  onNewServer: () => void
  onImportServer: () => void
  children: ReactNode
}

function NavItem({
  icon,
  label,
  active,
  onClick
}: {
  icon: ReactNode
  label: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      title={label}
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={`flex min-h-10 w-full items-center gap-3 rounded-btn px-3 text-sm font-medium transition-colors ${
        active ? 'bg-nav-active text-accent' : 'text-nav hover:bg-panel hover:text-text'
      }`}
    >
      <span className="h-[18px] w-[18px] shrink-0 [&>svg]:h-full [&>svg]:w-full">{icon}</span>
      <span className="hidden flex-1 truncate text-left min-[1000px]:inline">{label}</span>
    </button>
  )
}

function NavGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="hidden px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-faint min-[1000px]:block">
        {title}
      </p>
      {children}
    </div>
  )
}

export function AppShell({
  active,
  current,
  section,
  offline,
  onSection,
  onAllServers,
  onNewServer,
  onImportServer,
  children
}: Props) {
  return (
    <div className="flex h-screen bg-bg text-text">
      <aside className="flex w-16 shrink-0 flex-col bg-sidebar min-[1000px]:w-[248px]">
        <button
          type="button"
          onClick={onAllServers}
          className="flex h-[72px] shrink-0 items-center gap-3 px-3 min-[1000px]:px-5"
          title="All servers"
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
          className="mt-2 flex flex-1 flex-col gap-6 overflow-y-auto px-3"
        >
          <NavGroup title="Menu">
            <NavItem
              icon={<ServersIcon />}
              label="All servers"
              active={active === 'list'}
              onClick={onAllServers}
            />
            <NavItem
              icon={<PlusIcon />}
              label="New server"
              active={active === 'new'}
              onClick={onNewServer}
            />
            <NavItem
              icon={<ImportIcon />}
              label="Import server"
              active={active === 'import'}
              onClick={onImportServer}
            />
          </NavGroup>
          {current && section && (
            <NavGroup title="Server">
              {sidebarSectionsFor(current.type).map((s) => (
                <NavItem
                  key={s.id}
                  icon={SECTION_ICONS[s.id]}
                  label={s.label}
                  active={section === s.id}
                  onClick={() => onSection(s.id)}
                />
              ))}
            </NavGroup>
          )}
        </nav>

        <div className="hidden space-y-3 p-3 min-[1000px]:block">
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

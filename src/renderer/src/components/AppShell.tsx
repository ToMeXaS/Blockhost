import { useEffect, useRef, type ReactNode } from 'react'
import type { ServerView } from '../../../shared/types'
import { useOnlineCounts } from '../hooks/useOnlineCounts'
import { serverDot, serverLine } from '../lib/format'
import { DiskFree, DiskWarnings, DriveBar } from './DiskUsagePanel'
import { Logo, PlusIcon } from './icons'
import { ServerIcon } from './ServerIcon'
import { StatusMark } from './ui'
import { UpdateCard, UpdateReadyButton } from './UpdateCard'

interface Props {
  active: 'start' | 'new' | 'server'
  servers: ServerView[]
  current?: ServerView
  offline: boolean
  onOpenServer: (id: string) => void
  onHome: () => void
  onNewServer: () => void
  children: ReactNode
}

const rowClass = (active: boolean): string =>
  `flex w-full items-center justify-center gap-2.5 rounded-[7px] p-2 text-left transition-colors focus-visible:-outline-offset-2 min-[1000px]:justify-start ${
    active ? 'bg-nav-active' : 'hover:bg-bg'
  }`

function ServerRow({
  server,
  online,
  active,
  onClick
}: {
  server: ServerView
  online: number | undefined
  active: boolean
  onClick: () => void
}) {
  const line = serverLine(server, online)
  const dot = serverDot(server)
  const off = server.status === 'stopped' || server.status === 'crashed'
  const ref = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <button
      ref={ref}
      type="button"
      title={`${server.name}, ${line.toLowerCase()}`}
      aria-label={`${server.name}, ${line.toLowerCase()}`}
      aria-current={active ? 'true' : undefined}
      onClick={onClick}
      className={rowClass(active)}
    >
      <span className="relative shrink-0">
        {/* Without the text next to it, a server that's off is dimmed as well as marked red. */}
        <span className={`block ${off ? 'opacity-50 min-[1000px]:opacity-100' : ''}`}>
          <ServerIcon serverId={server.id} size={32} />
        </span>
        <span
          className={`absolute -bottom-0.5 -right-0.5 ring-2 min-[1000px]:hidden ${active ? 'ring-nav-active' : 'ring-sidebar'}`}
        >
          <StatusMark className={`block ${dot}`} />
        </span>
      </span>
      <span className="hidden min-w-0 flex-1 min-[1000px]:block">
        <span className="block truncate font-medium text-text">{server.name}</span>
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <StatusMark className={dot} />
          <span className="truncate">{line}</span>
        </span>
      </span>
    </button>
  )
}

/** Servers on the left; everything about the open one goes in `children`. */
export function AppShell({
  active,
  servers,
  current,
  offline,
  onOpenServer,
  onHome,
  onNewServer,
  children
}: Props) {
  const online = useOnlineCounts(servers)
  return (
    <div className="flex h-screen bg-bg text-text">
      <aside className="flex w-16 shrink-0 flex-col bg-sidebar min-[1000px]:w-56">
        <button
          type="button"
          onClick={onHome}
          className="mx-2 mt-2 flex h-11 shrink-0 items-center justify-center gap-2.5 rounded-btn px-2.5 focus-visible:-outline-offset-2 min-[1000px]:justify-start"
          title="Blockhost"
        >
          <Logo className="h-5 w-5 shrink-0" />
          <span className="hidden text-[15px] font-semibold min-[1000px]:inline">Blockhost</span>
        </button>

        <nav
          aria-label="Servers"
          className="mt-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-2"
        >
          {servers.map((s) => (
            <ServerRow
              key={s.id}
              server={s}
              online={online[s.id]}
              active={s.id === current?.id}
              onClick={() => onOpenServer(s.id)}
            />
          ))}
          <button
            type="button"
            title="New server"
            aria-label="New server"
            aria-current={active === 'new' ? 'page' : undefined}
            onClick={onNewServer}
            className={rowClass(active === 'new')}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-bg text-text-2">
              <PlusIcon className="h-4 w-4" />
            </span>
            <span className="hidden font-medium min-[1000px]:inline">New server</span>
          </button>
        </nav>

        <div className="hidden space-y-2.5 px-[18px] pb-4 pt-2 text-xs min-[1000px]:block">
          {current && <DiskWarnings server={current} />}
          <div className="space-y-1">
            <UpdateCard aside={current && <DiskFree server={current} />} />
            {current && <DriveBar server={current} />}
          </div>
        </div>
        <div className="p-3 min-[1000px]:hidden">
          <UpdateReadyButton />
        </div>
      </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {offline && (
          <div className="bg-warn-bg px-[22px] py-1.5 text-[13px] text-warn">
            You seem to be offline. Version lists may be out of date.
          </div>
        )}
        {children}
      </main>
    </div>
  )
}

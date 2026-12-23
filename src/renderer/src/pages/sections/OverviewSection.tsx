import type { ServerView } from '../../../../shared/types'
import { BackupCard } from '../../components/BackupCard'
import { ConsolePanel } from '../../components/ConsolePanel'
import { JoinPanel } from '../../components/JoinPanel'
import { OnlinePlayersCard } from '../../components/OnlinePlayersCard'
import { PerformancePanel } from '../../components/PerformancePanel'
import { StatePanel } from '../../components/StatePanel'
import { WorldsCard } from '../../components/WorldsCard'
import { useServerStats } from '../../hooks/useServerStats'
import type { Section } from '../../lib/routes'

interface Props {
  server: ServerView
  maxPlayers: number | null
  /** A start, stop or restart is on its way. */
  busy: boolean
  onStart: () => void
  onSection: (section: Section) => void
}

/** How the server is doing on the left; who can join, who did and its files on the right. */
export function OverviewSection({ server, maxPlayers, busy, onStart, onSection }: Props) {
  const stats = useServerStats(server.id, server.status)
  const running = server.status === 'running'

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_252px] items-start gap-3 min-[1000px]:grid-cols-[minmax(0,1fr)_284px] min-[1400px]:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-3">
        {running ? (
          <PerformancePanel server={server} stats={stats} />
        ) : (
          <StatePanel server={server} busy={busy} onStart={onStart} />
        )}
        {/* Reaches the bottom of the window below the panel above it. */}
        <ConsolePanel
          server={server}
          className="h-[max(320px,calc(100vh-322px))]"
          onOpenFull={() => onSection('console')}
        />
      </div>
      <div className="min-w-0 space-y-3">
        <JoinPanel server={server} onInvite={() => onSection('connect')} />
        {running && (
          <OnlinePlayersCard server={server} points={stats.points} maxPlayers={maxPlayers} />
        )}
        <BackupCard server={server} onOpenBackups={() => onSection('backups')} />
        <WorldsCard server={server} />
      </div>
    </div>
  )
}

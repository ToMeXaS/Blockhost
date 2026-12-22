import { useRef, useState } from 'react'
import type { ServerView } from '../../../../shared/types'
import { BackupCard } from '../../components/BackupCard'
import { ConsolePanel } from '../../components/ConsolePanel'
import { DetailsCard } from '../../components/DetailsCard'
import { OnlinePlayersCard } from '../../components/OnlinePlayersCard'
import { OverviewTiles } from '../../components/OverviewTiles'
import { UsageCard, type UsageView } from '../../components/UsageCard'
import { WorldsCard } from '../../components/WorldsCard'
import { useServerStats } from '../../hooks/useServerStats'
import { overviewTiles } from '../../lib/overviewTiles'
import type { Section } from '../../lib/routes'

interface Props {
  server: ServerView
  online: string[]
  maxPlayers: number | null
  onSection: (section: Section) => void
}

export function OverviewSection({ server, online, maxPlayers, onSection }: Props) {
  const stats = useServerStats(server.id, server.status)
  const [picked, setPicked] = useState<UsageView>('cpu')
  const usageRef = useRef<HTMLDivElement>(null)
  const running = server.status === 'running'
  // TPS can be picked on one run and not be reported on the next.
  const view = picked === 'tps' && !stats.tpsSupported ? 'cpu' : picked
  const tiles = overviewTiles({
    running,
    online: online.length,
    maxPlayers,
    ramMb: server.ramMb,
    tpsSupported: stats.tpsSupported,
    latest: stats.points.at(-1)
  })

  return (
    <div className="space-y-4">
      <OverviewTiles
        tiles={tiles}
        points={running ? stats.points : null}
        ramMb={server.ramMb}
        maxPlayers={maxPlayers}
        selected={running && view !== 'all' ? view : null}
        onSelect={(metric) => {
          setPicked(metric)
          // On a short window the chart is below the fold: bring it up so the click shows.
          usageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }}
      />
      <div className="grid items-start gap-5 grid-cols-[minmax(0,1fr)_212px] min-[1000px]:grid-cols-[minmax(0,1fr)_240px] min-[1400px]:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {/* Fills the window; a tall one leaves room for the chart underneath as well. */}
          <ConsolePanel
            server={server}
            className={
              running
                ? 'h-[max(320px,calc(100vh-215px))] [@media(min-height:880px)]:h-[calc(100vh-495px)]'
                : 'h-[max(320px,calc(100vh-185px))]'
            }
            onOpenFull={() => onSection('console')}
          />
          {running && (
            <div ref={usageRef} className="scroll-mb-4">
              <UsageCard server={server} stats={stats} view={view} onView={setPicked} />
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <OnlinePlayersCard server={server} />
          <BackupCard server={server} onOpenBackups={() => onSection('backups')} />
          <WorldsCard server={server} />
          <DetailsCard server={server} onEdit={() => onSection('settings')} />
        </div>
      </div>
    </div>
  )
}

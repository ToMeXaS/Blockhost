import { useState } from 'react'
import type { ServerView } from '../../../../shared/types'
import { BackupCard } from '../../components/BackupCard'
import { ConsolePanel } from '../../components/ConsolePanel'
import { DetailsCard } from '../../components/DetailsCard'
import { OnlinePlayersCard } from '../../components/OnlinePlayersCard'
import { OverviewTiles } from '../../components/OverviewTiles'
import { UsageCard } from '../../components/UsageCard'
import { WorldsCard } from '../../components/WorldsCard'
import { useServerStats } from '../../hooks/useServerStats'
import type { UsageMetric } from '../../lib/dashboard'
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
  const [metric, setMetric] = useState<UsageMetric>('cpu')
  const [showAll, setShowAll] = useState(false)
  const running = server.status === 'running'
  // TPS can be picked on one run and not be reported on the next.
  const shownMetric = metric === 'tps' && !stats.tpsSupported ? 'cpu' : metric
  const tiles = overviewTiles({
    running,
    online: online.length,
    maxPlayers,
    ramMb: server.ramMb,
    tpsSupported: stats.tpsSupported,
    latest: stats.points.at(-1)
  })

  return (
    <div className="space-y-4 pb-6">
      <OverviewTiles
        tiles={tiles}
        selected={running && !showAll ? shownMetric : null}
        onSelect={setMetric}
      />
      <div className="grid items-start gap-4 min-[1000px]:grid-cols-[minmax(0,62fr)_minmax(0,38fr)]">
        <div className="space-y-4">
          <ConsolePanel
            server={server}
            className="h-[420px]"
            onOpenFull={() => onSection('console')}
            compactWhenEmpty
          />
          {/* Usage only shows while running; stopped, the worlds fill that space instead. */}
          {running ? (
            <UsageCard
              server={server}
              stats={stats}
              metric={shownMetric}
              showAll={showAll}
              onShowAll={setShowAll}
            />
          ) : (
            <WorldsCard server={server} />
          )}
        </div>
        <div className="space-y-4">
          <OnlinePlayersCard server={server} maxPlayers={maxPlayers} className="max-h-[360px]" />
          <BackupCard server={server} onOpenBackups={() => onSection('backups')} />
          {running && <WorldsCard server={server} />}
          <DetailsCard server={server} onEdit={() => onSection('settings')} />
        </div>
      </div>
    </div>
  )
}

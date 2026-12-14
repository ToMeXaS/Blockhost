import type { ServerView } from '../../../../shared/types'
import { ConsolePanel } from '../../components/ConsolePanel'
import { OnlinePlayersCard } from '../../components/OnlinePlayersCard'
import { QuickTasks } from '../../components/QuickTasks'
import { ServerCard } from '../../components/ServerCard'
import { UsageCard } from '../../components/UsageCard'
import { WorldsCard } from '../../components/WorldsCard'
import { useServerStats } from '../../hooks/useServerStats'
import type { Section } from '../../lib/routes'

interface Props {
  server: ServerView
  online: string[]
  maxPlayers: number | null
  onSection: (section: Section) => void
  onChanged: () => void
  onMaxPlayersChanged: () => void
}

export function OverviewSection({
  server,
  online,
  maxPlayers,
  onSection,
  onChanged,
  onMaxPlayersChanged
}: Props) {
  const stats = useServerStats(server.id, server.status)
  return (
    <div className="grid items-start gap-4 pb-6 min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="space-y-4">
        <ServerCard
          server={server}
          online={online.length}
          maxPlayers={maxPlayers}
          onChanged={onChanged}
          onMaxPlayersChanged={onMaxPlayersChanged}
        />
        <WorldsCard server={server} />
        <QuickTasks server={server} onSection={onSection} />
        <OnlinePlayersCard server={server} maxPlayers={maxPlayers} className="max-h-[360px]" />
      </div>
      <div className="space-y-4">
        <ConsolePanel
          server={server}
          className="h-[380px]"
          onOpenFull={() => onSection('console')}
        />
        <UsageCard server={server} stats={stats} />
      </div>
    </div>
  )
}

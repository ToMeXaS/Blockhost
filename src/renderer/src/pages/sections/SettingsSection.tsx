import type { ServerView } from '../../../../shared/types'
import { ServerListingCard } from '../../components/ServerListingCard'
import { PageTitle, readableClass } from '../../components/ui'
import { ConfigRail, scrollToSection, useScrollSpy } from './config/ConfigRail'
import { DeleteServer } from './settings/DeleteServer'
import { GeneralSettings } from './settings/GeneralSettings'
import { PerformanceSettings } from './settings/PerformanceSettings'
import { StartupSettings } from './settings/StartupSettings'

interface Props {
  server: ServerView
  online: string[]
  maxPlayers: number | null
  onChanged: () => void
  onDeleted: () => void
}

const GROUPS = [
  { id: 'settings-general', label: 'General' },
  { id: 'settings-startup', label: 'Startup & restarts' },
  { id: 'settings-performance', label: 'Performance' },
  { id: 'settings-listing', label: 'Server listing' },
  { id: 'settings-delete', label: 'Delete server' }
]
const GROUP_IDS = GROUPS.map((g) => g.id)

/** Every setting on one page, so moving between groups never drops an unsaved edit. */
export function SettingsSection({ server, online, maxPlayers, onChanged, onDeleted }: Props) {
  const active = useScrollSpy(GROUP_IDS)
  const contents = [
    <GeneralSettings server={server} onChanged={onChanged} />,
    <StartupSettings server={server} onChanged={onChanged} />,
    <PerformanceSettings server={server} onChanged={onChanged} />,
    <ServerListingCard
      server={server}
      online={online}
      maxPlayers={maxPlayers}
      onChanged={onChanged}
    />,
    <DeleteServer server={server} onDeleted={onDeleted} />
  ]
  return (
    <div className={`${readableClass} space-y-4 pb-6`}>
      <PageTitle
        title="Settings"
        description="Saved as you change them, unless a group has its own Save button."
      />
      <div className="grid grid-cols-[170px_minmax(0,1fr)] gap-6">
        <ConfigRail items={GROUPS} active={active} onSelect={scrollToSection} />
        <div className="min-w-0 space-y-4">
          {GROUPS.map((group, i) => (
            <div key={group.id} id={group.id} className="scroll-mt-2">
              {contents[i]}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

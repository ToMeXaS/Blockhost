import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import type { ConfigFileInfo, ServerPatch, ServerView } from '../../../../shared/types'
import { useToast } from '../../components/Toaster'
import { Button, EmptyState, ErrorText, Notice } from '../../components/ui'
import { useDrafts } from '../../hooks/useDrafts'
import { useIconDraft } from '../../hooks/useIconDraft'
import { usePropertyDraft } from '../../hooks/usePropertyDraft'
import { useServerDraft } from '../../hooks/useServerDraft'
import { api, errorMessage } from '../../lib/api'
import { groupProperties, propertyCategory } from '../../lib/propertyCatalog'
import {
  findServerSettings,
  SERVER_GROUPS,
  SERVER_SETTINGS,
  type ServerGroupId
} from '../../lib/settingsIndex'
import { ConfigFileSettings } from './settings/ConfigFileSettings'
import { DeleteServer } from './settings/DeleteServer'
import { ListingSettings } from './settings/ListingSettings'
import { MemorySettings } from './settings/MemorySettings'
import { NameSettings } from './settings/NameSettings'
import { GroupPanel, SettingsSearch } from './settings/parts'
import { PropertySettings } from './settings/PropertySettings'
import { RestartSettings } from './settings/RestartSettings'
import { SaveBar } from './settings/SaveBar'
import { SettingsRail, type RailItem, type RailSection } from './settings/SettingsRail'

interface Props {
  server: ServerView
  online: string[]
  maxPlayers: number | null
  onChanged: () => void
  onDeleted: () => void
}

const FIRST_GROUP: ServerGroupId = 'name'
/** Kept while the app runs, so coming back from the console lands on the same settings. */
let lastGroup: string = FIRST_GROUP

/** The group a changed setting is shown in. */
const PATCH_GROUPS: Partial<Record<keyof ServerPatch, ServerGroupId>> = {
  name: 'name',
  autoRestart: 'restarts',
  startOnLaunch: 'restarts',
  dailyRestart: 'restarts',
  confirmStop: 'restarts',
  allowControl: 'restarts',
  ramMb: 'memory',
  diskLimitMb: 'memory',
  javaPath: 'memory',
  jvmArgs: 'memory',
  optimizedFlags: 'memory'
}

/**
 * Everything that can be set for a server: one group at a time, one search over all of them and
 * one bar that saves every change, in whichever group it was made.
 */
export function SettingsSection({ server, online, maxPlayers, onChanged, onDeleted }: Props) {
  const toast = useToast()
  const drafts = useDrafts(server, onChanged)
  const { registry, statuses } = drafts
  const settings = useServerDraft(registry, server)
  const properties = usePropertyDraft(registry, server)
  const icon = useIconDraft(registry, server.id)

  const [files, setFiles] = useState<ConfigFileInfo[] | null>(null)
  /** Files that were opened or searched; they stay mounted because they hold their own edits. */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [picked, setPicked] = useState(lastGroup)
  const [typed, setTyped] = useState('')
  const query = useDeferredValue(typed.trim())
  const [fileMatches, setFileMatches] = useState<Record<string, number | undefined>>({})
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api
      .listConfigFiles(server.id)
      .then(setFiles)
      .catch((err) => {
        setFiles([])
        toast.error(errorMessage(err))
      })
    // toast is stable for the provider's lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.id])

  const { entries, edits } = properties
  const propertyGroups = useMemo(
    () => (entries ? groupProperties(entries, query) : []),
    [entries, query]
  )
  // A group with nothing in it yet is left out; Other always has the row that adds a line.
  const listedGroups = useMemo(
    () =>
      (entries ? groupProperties(entries) : []).filter((g) => g.rows.length || g.id === 'other'),
    [entries]
  )
  const shown = useMemo(() => (query ? findServerSettings(query) : null), [query])

  const known = new Set<string>([
    ...SERVER_GROUPS.map((g) => g.id),
    ...listedGroups.map((g) => g.id),
    ...(files ?? []).map((f) => f.id)
  ])
  const loading = files === null || (entries === null && !properties.error)
  const active = known.has(picked) || loading ? picked : FIRST_GROUP

  // The search covers every file, so all of them are read once it is used.
  const searching = query !== ''
  useEffect(() => {
    if (!files) return
    const wanted = searching
      ? files.map((f) => f.id)
      : files.some((f) => f.id === active)
        ? [active]
        : []
    setOpened((prev) => (wanted.every((id) => prev.has(id)) ? prev : new Set([...prev, ...wanted])))
  }, [files, searching, active])

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [active, query])

  const open = useCallback((id: string) => {
    lastGroup = id
    setPicked(id)
    setTyped('')
  }, [])
  const onMatches = useCallback(
    (id: string, count: number | undefined) =>
      setFileMatches((prev) => (prev[id] === count ? prev : { ...prev, [id]: count })),
    []
  )

  const dirty = new Set<string>([
    ...Object.keys(settings.patch).map((key) => PATCH_GROUPS[key as keyof ServerPatch] ?? ''),
    ...[...edits.keys()].map((key) => (key === 'motd' ? 'listing' : propertyCategory(key))),
    ...(icon.edit === undefined ? [] : ['listing']),
    ...Object.keys(statuses).filter((id) => statuses[id]!.count > 0)
  ])

  const matches = (id: string): number | undefined => {
    if (!shown) return undefined
    if (SERVER_GROUPS.some((g) => g.id === id))
      return SERVER_SETTINGS.filter((s) => s.group === id && shown.has(s.id)).length
    return propertyGroups.find((g) => g.id === id)?.rows.length ?? fileMatches[id] ?? 0
  }
  const visible = (id: string): boolean => (shown ? (matches(id) ?? 0) > 0 : id === active)

  const railItem = ({ id, label }: { id: string; label: string }): RailItem => ({
    id,
    label,
    matches: matches(id),
    dirty: dirty.has(id)
  })
  const rail: RailSection[] = [
    {
      label: 'This server',
      items: SERVER_GROUPS.filter((g) => g.id !== 'delete').map(railItem)
    },
    { label: 'Game rules', items: listedGroups.map(railItem) },
    { label: 'Config files', items: (files ?? []).map(railItem) },
    { items: [{ ...railItem(SERVER_GROUPS.find((g) => g.id === 'delete')!), danger: true }] }
  ].filter((section) => section.items.length > 0)

  const serverGroups: Record<ServerGroupId, ReactNode> = {
    name: <NameSettings server={server} draft={settings} onChanged={onChanged} />,
    listing: (
      <ListingSettings
        server={server}
        online={online}
        maxPlayers={maxPlayers}
        properties={properties}
        icon={icon}
      />
    ),
    restarts: <RestartSettings draft={settings} />,
    memory: <MemorySettings draft={settings} />,
    delete: <DeleteServer server={server} onDeleted={onDeleted} />
  }

  const reading = searching && (files ?? []).some((f) => fileMatches[f.id] === undefined)
  const found = [...known].some(visible)
  const serverUp = server.status !== 'stopped' && server.status !== 'crashed'

  return (
    <SettingsSearch.Provider value={{ query, shown }}>
      <div className="flex h-full min-h-0 gap-3.5">
        <SettingsRail
          query={typed}
          onQuery={setTyped}
          sections={rail}
          active={searching ? null : active}
          onSelect={open}
        />
        <div className="flex min-w-0 max-w-[820px] flex-1 flex-col">
          <div
            ref={scrollRef}
            className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-0.5 [scrollbar-gutter:stable]"
          >
            <fieldset disabled={drafts.saving} className="m-0 min-w-0 space-y-3 border-0 p-0 pb-4">
              {SERVER_GROUPS.filter((g) => g.id !== 'delete' && visible(g.id)).map((g) => (
                <GroupPanel key={g.id} title={g.label}>
                  {serverGroups[g.id]}
                </GroupPanel>
              ))}

              {properties.error && !searching && active !== 'listing' && (
                <ErrorText>{properties.error}</ErrorText>
              )}
              {propertyGroups
                .filter((g) => visible(g.id))
                .map((g) => (
                  <GroupPanel
                    key={g.id}
                    title={g.label}
                    aside={
                      <span className="shrink-0 font-mono text-xs text-muted">
                        server.properties
                      </span>
                    }
                  >
                    {entries && entries.length <= 2 && !searching && (
                      <div className="mb-4">
                        <Notice tone="info">
                          Start the server once to see every setting. These are the main ones.
                        </Notice>
                      </div>
                    )}
                    <PropertySettings group={g} properties={properties} />
                  </GroupPanel>
                ))}

              {(files ?? [])
                .filter((f) => opened.has(f.id))
                .map((f) => (
                  <div key={f.id} hidden={!visible(f.id)}>
                    <ConfigFileSettings
                      server={server}
                      file={f}
                      registry={registry}
                      onMatches={onMatches}
                      onOpen={() => open(f.id)}
                    />
                  </div>
                ))}

              {visible('delete') && (
                <GroupPanel title="Delete server">{serverGroups.delete}</GroupPanel>
              )}

              {searching && reading && <p className="text-muted">Searching the config files…</p>}
              {searching && !reading && !found && (
                <EmptyState action={<Button onClick={() => setTyped('')}>Clear the search</Button>}>
                  No setting matches “{query}”. Try another word, or the name a guide uses for it.
                </EmptyState>
              )}
            </fieldset>
          </div>
          <SaveBar drafts={drafts} serverUp={serverUp} />
        </div>
      </div>
    </SettingsSearch.Provider>
  )
}

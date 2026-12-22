import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CONTENT_SOURCE_LABELS,
  type ContentSource,
  type InstalledContent,
  type InstalledContentList,
  type ServerView
} from '../../../../../shared/types'
import {
  Badge,
  Button,
  EmptyState,
  ErrorText,
  inputClass,
  Menu,
  Notice,
  PageTitle,
  Segmented,
  Select,
  Switch,
  Table,
  Td,
  Th,
  trClass
} from '../../../components/ui'
import { MoreIcon } from '../../../components/icons'
import { useToast } from '../../../components/Toaster'
import { api, errorMessage } from '../../../lib/api'
import {
  countFor,
  filterInstalled,
  type InstalledFilter,
  type InstalledSort
} from '../../../lib/contentFilters'
import { sourceLabel } from './SourceBadge'

interface Props {
  server: ServerView
  /** "Plugins" or "Mods"; `noun` is the same in lower case. */
  title: string
  noun: string
  refreshKey: number
  onOpenProject: (ref: { source: ContentSource; projectId: string }) => void
  /** Opens the browser for adding more; absent when no site has any for this server. */
  onBrowse?: () => void
}

export function InstalledList({ server, title, noun, refreshKey, onOpenProject, onBrowse }: Props) {
  const locked =
    server.status === 'starting' || server.status === 'running' || server.status === 'stopping'
  const toast = useToast()
  const [list, setList] = useState<InstalledContentList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [filter, setFilter] = useState<InstalledFilter>('all')
  const [sort, setSort] = useState<InstalledSort>('name')
  const [text, setText] = useState('')

  const load = useCallback(async () => {
    try {
      setList(await api.contentInstalled(server.id))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [server.id])
  useEffect(() => {
    void load()
  }, [load, refreshKey])

  const items = list?.items ?? []
  const shown = useMemo(
    () => filterInstalled(items, { filter, sort, text }),
    [items, filter, sort, text]
  )
  const updates = countFor(items, 'updates')

  async function act(key: string, action: () => Promise<void>) {
    setBusy(key)
    try {
      await action()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
      void load()
    }
  }

  const toggle = (item: InstalledContent, enabled: boolean) => {
    if (
      !enabled &&
      item.neededBy.length &&
      !window.confirm(`${item.title} is needed by ${item.neededBy.join(', ')}. Disable anyway?`)
    )
      return
    void act(item.fileName, () => api.contentSetEnabled(server.id, item.fileName, enabled))
  }

  const update = (item: InstalledContent) =>
    act(item.fileName, async () => {
      const r = await api.contentUpdate(server.id, item.fileName)
      if (r.installed[0]) toast.success(`Updated ${item.title} to ${r.installed[0].versionNumber}.`)
      else toast.info(`${item.title} is up to date.`)
    })

  const updateAll = () =>
    act('*', async () => {
      const r = await api.contentUpdateAll(server.id)
      const parts = [`Updated ${r.updated.length}`]
      if (r.failed.length)
        parts.push(
          `${r.failed.length} failed: ${r.failed.map((f) => `${f.title} (${f.message})`).join('; ')}`
        )
      ;(r.failed.length ? toast.error : toast.success)(parts.join(', '))
    })

  const remove = (item: InstalledContent) =>
    act(item.fileName, async () => {
      const orphans = await api.contentOrphans(server.id, item.fileName)
      const lead = item.neededBy.length
        ? `${item.title} is needed by ${item.neededBy.join(', ')}. Remove anyway?`
        : `Remove ${item.title}?`
      if (!window.confirm(lead)) return
      const removeOrphans =
        orphans.length > 0 &&
        window.confirm(
          `Also remove ${orphans.length} ${orphans.length === 1 ? 'dependency' : 'dependencies'} no longer needed (${orphans.map((o) => o.title).join(', ')})?`
        )
      await api.contentRemove(server.id, item.fileName, removeOrphans)
      toast.success(`Removed ${item.title}${removeOrphans ? ` and ${orphans.length} more` : ''}.`)
    })

  const setBeta = (value: boolean) => act('beta', () => api.contentSetIncludeBeta(server.id, value))

  const count = (which: InstalledFilter): string => {
    const n = countFor(items, which)
    return n > 0 ? ` ${n}` : ''
  }
  const openItem = (item: InstalledContent) => {
    if (item.source !== 'manual' && item.projectId)
      onOpenProject({ source: item.source, projectId: item.projectId })
  }

  return (
    <div className="space-y-4">
      <PageTitle
        title={title}
        description={locked ? `Stop the server to change ${noun}.` : undefined}
        actions={
          <>
            {updates > 0 && (
              <Button disabled={locked || busy !== null} onClick={() => void updateAll()}>
                {busy === '*' ? 'Updating…' : `Update all (${updates})`}
              </Button>
            )}
            {onBrowse && (
              <Button variant="primary" onClick={onBrowse}>
                Add {noun}
              </Button>
            )}
          </>
        }
      />
      {error && (
        <div className="flex items-center gap-3 text-sm text-muted">
          <ErrorText>{error}</ErrorText>
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      )}
      {list && list.offline.length > 0 && (
        <Notice tone="warn">
          <div className="flex items-center gap-3">
            Couldn&apos;t check {list.offline.map((s) => CONTENT_SOURCE_LABELS[s]).join(', ')} for
            updates.
            <Button size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        </Notice>
      )}
      {!list ? (
        !error && <p className="text-sm text-muted">Loading…</p>
      ) : items.length === 0 ? (
        <EmptyState>
          No {noun} installed yet.
          {!onBrowse && ' Put their .jar files in the server folder to add them.'}
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="w-44">
              <input
                type="search"
                className={inputClass}
                placeholder={`Filter ${noun}`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-label={`Filter ${noun}`}
              />
            </div>
            <Segmented
              label="Show"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `All${count('all')}` },
                { value: 'updates', label: `Updates${count('updates')}` },
                { value: 'disabled', label: `Disabled${count('disabled')}` },
                { value: 'manual', label: `Manual${count('manual')}` }
              ]}
            />
            <Select
              aria-label="Sort"
              value={sort}
              onChange={setSort}
              options={[
                { value: 'name', label: 'By name' },
                { value: 'recent', label: 'Newest first' }
              ]}
            />
            <label className="ml-auto flex items-center gap-2 text-[13px] text-muted">
              Include beta versions
              <Switch
                label="Include beta versions"
                checked={list.includeBeta}
                disabled={busy !== null}
                onChange={setBeta}
              />
            </label>
          </div>
          {shown.length === 0 ? (
            <p className="text-sm text-muted">No {noun} match.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Name</Th>
                  <Th>Version</Th>
                  <Th>Source</Th>
                  <Th>Enabled</Th>
                  <Th className="w-10">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {shown.map((item) => (
                  <tr key={item.fileName} className={trClass}>
                    <Td className="w-full max-w-0">
                      <div className="flex items-center gap-2.5">
                        {item.iconUrl ? (
                          <img
                            src={item.iconUrl}
                            alt=""
                            className="h-6 w-6 shrink-0 rounded-sm bg-panel-2"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="h-6 w-6 shrink-0 rounded-sm bg-panel-2"
                          />
                        )}
                        {item.source !== 'manual' && item.projectId ? (
                          <button
                            type="button"
                            title={item.title}
                            className="truncate text-left font-medium text-text hover:underline"
                            onClick={() => openItem(item)}
                          >
                            {item.title}
                          </button>
                        ) : (
                          <span title={item.title} className="truncate font-medium text-text">
                            {item.title}
                          </span>
                        )}
                        {item.isDependency && <Badge>Dependency</Badge>}
                      </div>
                    </Td>
                    <Td className="whitespace-nowrap">
                      <span className="flex items-center gap-2">
                        {item.versionNumber ?? <span className="text-faint">Unknown</span>}
                        {item.update && (
                          <Button
                            size="sm"
                            className="-my-1"
                            disabled={locked || busy !== null}
                            title={locked ? `Stop the server to update ${noun}` : undefined}
                            onClick={() => void update(item)}
                          >
                            {busy === item.fileName
                              ? 'Updating…'
                              : `Update to ${item.update.versionNumber}`}
                          </Button>
                        )}
                      </span>
                    </Td>
                    <Td className="whitespace-nowrap text-muted">{sourceLabel(item.source)}</Td>
                    <Td>
                      <Switch
                        label={`${item.disabled ? 'Enable' : 'Disable'} ${item.title}`}
                        checked={!item.disabled}
                        disabled={locked || busy !== null}
                        onChange={(on) => toggle(item, on)}
                      />
                    </Td>
                    <Td className="py-1">
                      <Menu
                        label={`Actions for ${item.title}`}
                        align="right"
                        buttonClassName="inline-flex h-7 w-7 items-center justify-center rounded-btn text-muted transition-colors hover:bg-panel-2 hover:text-text"
                        button={<MoreIcon className="h-4 w-4" />}
                        items={[
                          ...(item.update
                            ? [
                                {
                                  label: `Update to ${item.update.versionNumber}`,
                                  onSelect: () => void update(item),
                                  disabled: locked || busy !== null
                                }
                              ]
                            : []),
                          ...(item.source !== 'manual' && item.projectId
                            ? [
                                {
                                  label: 'Open page',
                                  onSelect: () =>
                                    onOpenProject({
                                      source: item.source as ContentSource,
                                      projectId: item.projectId!
                                    })
                                }
                              ]
                            : []),
                          {
                            label: 'Remove',
                            danger: true,
                            onSelect: () => void remove(item),
                            disabled: locked || busy !== null
                          }
                        ]}
                      />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </>
      )}
    </div>
  )
}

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
  Card,
  EmptyState,
  ErrorText,
  inputClass,
  listClass,
  listRowClass,
  Menu,
  Notice,
  PageTitle,
  rowMenuClass,
  Segmented,
  Select,
  Switch
} from '../../../components/ui'
import { useConfirm } from '../../../components/ConfirmDialog'
import { MoreIcon } from '../../../components/icons'
import { useToast } from '../../../components/Toaster'
import { api, errorMessage } from '../../../lib/api'
import {
  countFor,
  filterInstalled,
  type InstalledFilter,
  type InstalledSort
} from '../../../lib/contentFilters'
import { ProjectIcon } from './ProjectIcon'
import { sourceLabel } from './SourceBadge'

const listNames = (names: string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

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
  const { ask, dialog } = useConfirm()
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

  const toggle = async (item: InstalledContent, enabled: boolean) => {
    if (!enabled && item.neededBy.length > 0) {
      const answer = await ask({
        title: `Turn off ${item.title}?`,
        body: `${listNames(item.neededBy)} won’t work without it.`,
        confirmLabel: 'Turn it off'
      })
      if (!answer) return
    }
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
      const answer = await ask({
        title: `Remove ${item.title}?`,
        body: item.neededBy.length > 0 && `${listNames(item.neededBy)} won’t work without it.`,
        confirmLabel: 'Remove',
        danger: true,
        option:
          orphans.length > 0
            ? `Also remove ${listNames(orphans.map((o) => o.title))}, which nothing else needs`
            : undefined
      })
      if (!answer) return
      const removeOrphans = orphans.length > 0 && answer.option
      await api.contentRemove(server.id, item.fileName, removeOrphans)
      toast.success(`Removed ${item.title}${removeOrphans ? ` and ${orphans.length} more` : ''}.`)
    })

  const setBeta = (value: boolean) => act('beta', () => api.contentSetIncludeBeta(server.id, value))

  const count = (which: InstalledFilter): string => {
    const n = countFor(items, which)
    return n > 0 ? ` ${n}` : ''
  }
  const blocked = locked || busy !== null
  const why = locked ? `Stop the server to change ${noun}` : undefined

  return (
    <div className="space-y-3">
      <PageTitle
        title={title}
        description={locked ? `Stop the server to change ${noun}.` : undefined}
        actions={
          <>
            {updates > 1 && (
              <Button disabled={blocked} title={why} onClick={() => void updateAll()}>
                {busy === '*'
                  ? 'Updating…'
                  : updates === 2
                    ? 'Update both'
                    : `Update all ${updates}`}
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
        <div className="flex items-center gap-3">
          <ErrorText>{error}</ErrorText>
          <Button size="sm" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      )}
      {list && list.offline.length > 0 && (
        <Notice tone="warn">
          <div className="flex items-center justify-between gap-3">
            Couldn’t ask {listNames(list.offline.map((s) => CONTENT_SOURCE_LABELS[s]))} about
            updates.
            <Button size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        </Notice>
      )}
      {!list ? (
        !error && <p className="text-muted">Loading…</p>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState>
            {onBrowse
              ? `No ${noun} yet. “Add ${noun}” finds ones that work with ${server.mcVersion} and installs them for you.`
              : `No ${noun} yet. Put their .jar files in the server folder to add them.`}
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <input
              type="search"
              className={`${inputClass} !w-36`}
              placeholder={`Find ${noun}`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label={`Find in your ${noun}`}
            />
            <Segmented
              label="Show"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `All${count('all')}` },
                { value: 'updates', label: `Updates${count('updates')}` },
                { value: 'disabled', label: `Turned off${count('disabled')}` },
                { value: 'manual', label: `Added by hand${count('manual')}` }
              ]}
            />
            <Select
              aria-label="Sort"
              className="w-32"
              value={sort}
              onChange={setSort}
              options={[
                { value: 'name', label: 'By name' },
                { value: 'recent', label: 'Newest first' }
              ]}
            />
            <span className="ml-auto flex items-center gap-2 text-[13px] text-muted">
              Include betas
              <Switch
                label="Include beta versions"
                checked={list.includeBeta}
                disabled={busy !== null}
                onChange={setBeta}
              />
            </span>
          </div>
          {shown.length === 0 ? (
            <p className="text-muted">None of your {noun} match.</p>
          ) : (
            <ul className={listClass}>
              {shown.map((item) => {
                const ref =
                  item.source !== 'manual' && item.projectId
                    ? { source: item.source, projectId: item.projectId }
                    : null
                return (
                  <li key={item.fileName} className={listRowClass}>
                    <span className={item.disabled ? 'opacity-50' : ''}>
                      <ProjectIcon url={item.iconUrl} title={item.title} size={36} />
                    </span>
                    <div className={`min-w-0 flex-1 ${item.disabled ? 'text-muted' : ''}`}>
                      <div className="flex items-center gap-2">
                        {ref ? (
                          <button
                            type="button"
                            title={item.title}
                            className="truncate text-left font-medium hover:underline"
                            onClick={() => onOpenProject(ref)}
                          >
                            {item.title}
                          </button>
                        ) : (
                          <span title={item.title} className="truncate font-medium">
                            {item.title}
                          </span>
                        )}
                        {item.isDependency && (
                          <span
                            title={
                              item.neededBy.length > 0
                                ? `Needed by ${listNames(item.neededBy)}`
                                : undefined
                            }
                          >
                            <Badge>Needed by others</Badge>
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[13px] text-muted">
                        {item.versionNumber ?? 'Unknown version'}, {sourceText(item.source)}
                        {item.update && (
                          <span className="text-text-2">, {item.update.versionNumber} is out</span>
                        )}
                      </p>
                    </div>
                    {item.update ? (
                      <Button
                        size="sm"
                        disabled={blocked}
                        title={why}
                        aria-label={`Update ${item.title}`}
                        onClick={() => void update(item)}
                      >
                        {busy === item.fileName ? 'Updating…' : 'Update'}
                      </Button>
                    ) : (
                      item.source !== 'manual' &&
                      !list.offline.includes(item.source) && (
                        <span className="shrink-0 text-[13px] text-muted">Up to date</span>
                      )
                    )}
                    <Switch
                      label={`${item.disabled ? 'Turn on' : 'Turn off'} ${item.title}`}
                      checked={!item.disabled}
                      disabled={blocked}
                      onChange={(on) => void toggle(item, on)}
                    />
                    <Menu
                      label={`More for ${item.title}`}
                      align="right"
                      buttonClassName={rowMenuClass}
                      button={<MoreIcon className="h-4 w-4" />}
                      items={[
                        ...(ref
                          ? [{ label: 'About and versions', onSelect: () => onOpenProject(ref) }]
                          : []),
                        {
                          label: 'Remove',
                          hint: why,
                          danger: true,
                          onSelect: () => void remove(item),
                          disabled: blocked
                        }
                      ]}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
      {dialog}
    </div>
  )
}

const sourceText = (source: ContentSource | 'manual'): string =>
  source === 'manual' ? 'added by hand' : `from ${sourceLabel(source)}`

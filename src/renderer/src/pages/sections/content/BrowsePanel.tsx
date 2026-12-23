import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  CONTENT_CATEGORIES,
  CONTENT_CATEGORY_LABELS,
  CONTENT_SOURCE_LABELS,
  type ContentCategory,
  type ContentRef,
  type ContentSearchHit,
  type ContentSort,
  type ContentSource,
  type ServerView
} from '../../../../../shared/types'
import {
  Badge,
  Button,
  ErrorText,
  inputClass,
  listClass,
  listRowClass,
  Select
} from '../../../components/ui'
import { CheckIcon } from '../../../components/icons'
import { useToast } from '../../../components/Toaster'
import { api, errorMessage } from '../../../lib/api'
import { groupHits } from '../../../lib/groupHits'
import { ProjectIcon } from './ProjectIcon'
import { SourceBadge } from './SourceBadge'
import { useContentSearch } from './useContentSearch'

const SORT_LABELS: Record<ContentSort, string> = {
  relevance: 'Best match',
  downloads: 'Most downloads',
  updated: 'Recently updated',
  newest: 'Newest'
}

export function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}

interface Props {
  server: ServerView
  noun: string
  available: { source: ContentSource; label: string }[]
  onOpen: (hit: ContentSearchHit) => void
  onInstalled: (restartNeeded: boolean) => void
  /** A project installed elsewhere (the detail view); flagged installed in the results. */
  installedRef?: ContentRef | null
}

export function BrowsePanel({ server, noun, available, onOpen, onInstalled, installedRef }: Props) {
  // Stable identity: the hook re-searches whenever this array changes.
  const sourceIds = useMemo(() => available.map((a) => a.source), [available])
  const s = useContentSearch(server.id, sourceIds)
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const groups = useMemo(() => groupHits(s.hits), [s.hits])

  useEffect(() => {
    if (installedRef) s.markInstalled(installedRef)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installedRef])

  async function install(hit: ContentSearchHit) {
    setBusy(`${hit.source}:${hit.projectId}`)
    try {
      const r = await api.contentInstall(server.id, {
        source: hit.source,
        projectId: hit.projectId
      })
      const [main, ...deps] = r.installed
      if (main) {
        const extra = deps.map((d) => d.title).join(', ')
        toast.success(
          `Installed ${main.title}${deps.length ? `, and ${extra}, which it needs` : ''}.`
        )
      } else toast.info(`${hit.title} is already installed.`)
      s.markInstalled(hit)
      onInstalled(r.restartNeeded)
    } catch (err) {
      const e = err as { code?: string; details?: { externalUrl?: string } }
      if (e.code === 'CONTENT_EXTERNAL_ONLY' && e.details?.externalUrl) {
        toast.info(`${hit.title} must be downloaded from its own page.`)
        api
          .openExternal(e.details.externalUrl)
          .catch((openErr) => toast.error(errorMessage(openErr)))
      } else toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const status = (src: ContentSource) => s.statuses.find((x) => x.source === src)

  return (
    <div className="space-y-2">
      {/* Stays in view while scrolling results. */}
      <div className="sticky top-0 z-10 space-y-2.5 bg-bg py-2">
        {available.length > 1 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Sites to search">
            {available.map(({ source, label }) => {
              const on = s.sources.includes(source)
              const st = status(source)
              return (
                <Fragment key={source}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => s.toggleSource(source)}
                    className={`inline-flex h-7 items-center gap-1.5 rounded-btn px-2.5 text-[13px] font-medium transition-colors ${on ? 'bg-raise text-text' : 'bg-panel text-muted hover:text-text'}`}
                    title={st?.message}
                  >
                    {on && <CheckIcon className="h-3.5 w-3.5 text-muted" />}
                    {label}
                    {on && st?.status === 'ok' && (
                      <span className="text-xs font-normal text-muted">{st.total}</span>
                    )}
                    {on && st?.status === 'error' && (
                      <span className="text-xs font-normal text-danger">unavailable</span>
                    )}
                    {on && st?.status === 'skipped' && (
                      <span className="text-xs font-normal text-muted">
                        nothing in this category
                      </span>
                    )}
                  </button>
                  {on && st?.status === 'error' && (
                    <Button size="sm" variant="ghost" title={st.message} onClick={s.retry}>
                      Try {label} again
                    </Button>
                  )}
                </Fragment>
              )
            })}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            className={`${inputClass} min-w-[220px] flex-1`}
            placeholder={`Search ${noun} for ${server.mcVersion}`}
            value={s.text}
            onChange={(e) => s.setText(e.target.value)}
            aria-label={`Search ${noun}`}
          />
          <Select<ContentCategory | ''>
            aria-label="Category"
            value={s.category ?? ''}
            onChange={(v) => s.setCategory(v || null)}
            options={[
              { value: '', label: 'All categories' },
              ...CONTENT_CATEGORIES.map((c) => ({ value: c, label: CONTENT_CATEGORY_LABELS[c] }))
            ]}
          />
          <Select
            aria-label="Sort"
            value={s.sort}
            onChange={s.setSort}
            options={(Object.keys(SORT_LABELS) as ContentSort[]).map((k) => ({
              value: k,
              label: SORT_LABELS[k]
            }))}
          />
        </div>
      </div>
      {s.error ? (
        <div className="flex items-center gap-3 text-sm text-muted">
          <ErrorText>{s.error}</ErrorText>
          <Button size="sm" variant="ghost" onClick={s.retry}>
            Try again
          </Button>
        </div>
      ) : (
        <>
          {!s.sources.length && <p className="text-muted">Pick at least one site to search.</p>}
          {!s.loading && s.sources.length > 0 && groups.length === 0 && (
            <p className="text-muted">No {noun} found for this server.</p>
          )}
          <ul className={`${listClass} empty:hidden`}>
            {groups.map(({ key, primary: hit, hits, downloads, installed }) => {
              return (
                <li key={key} className={listRowClass}>
                  <ProjectIcon url={hit.iconUrl} title={hit.title} size={40} />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      className="group block w-full text-left"
                      onClick={() => onOpen(hit)}
                    >
                      <div className="flex items-baseline gap-2">
                        <span className="truncate font-medium text-text group-hover:underline">
                          {hit.title}
                        </span>
                        {hit.author && (
                          <span className="truncate text-[13px] text-muted">by {hit.author}</span>
                        )}
                      </div>
                      <div className="line-clamp-1 text-[13px] text-muted" title={hit.description}>
                        {hit.description}
                      </div>
                    </button>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {hits.length === 1 ? (
                        <SourceBadge source={hit.source} />
                      ) : (
                        // A project listed on several sites: each badge opens that listing.
                        hits.map((h) => (
                          <button
                            key={h.source}
                            type="button"
                            className="rounded-sm hover:opacity-80"
                            title={`Open on ${CONTENT_SOURCE_LABELS[h.source]}`}
                            onClick={() => onOpen(h)}
                          >
                            <SourceBadge source={h.source} />
                          </button>
                        ))
                      )}
                      <span className="text-xs text-muted">
                        {formatDownloads(downloads)} downloads
                      </span>
                      {hit.untestedOnVersion && (
                        <Badge tone="warn">Not tested on {server.mcVersion}</Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex w-24 shrink-0 justify-end">
                    {installed ? (
                      <span className="text-[13px] text-muted">Installed</span>
                    ) : (
                      <Button size="sm" disabled={busy !== null} onClick={() => void install(hit)}>
                        {busy === key ? 'Installing…' : 'Install'}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {s.loading && <p className="text-muted">Searching…</p>}
          {s.pageError && (
            <div className="flex items-center gap-3 text-sm text-muted">
              <ErrorText>{s.pageError}</ErrorText>
              <Button size="sm" variant="ghost" onClick={s.retryPage}>
                Try again
              </Button>
            </div>
          )}
          {!s.loading && !s.pageError && s.canLoadMore && (
            <Button className="w-full" onClick={s.loadMore}>
              Load more
            </Button>
          )}
        </>
      )}
    </div>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  CONTENT_LABELS,
  type ContentRef,
  type ContentSearchHit,
  type ContentSource,
  type ServerView
} from '../../../../shared/types'
import { ArrowLeftIcon } from '../../components/icons'
import { Notice, PageTitle, readableClass } from '../../components/ui'
import { api } from '../../lib/api'
import { BrowsePanel } from './content/BrowsePanel'
import { InstalledList } from './content/InstalledList'
import { ProjectDetail } from './content/ProjectDetail'

// The page scrolls inside an ancestor (ServerPage's overflow-auto wrapper), not the window.
function findScroller(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p
  }
  return null
}

export function ContentSection({ server }: { server: ServerView }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const savedScroll = useRef(0)
  const [lastInstalled, setLastInstalled] = useState<ContentRef | null>(null)
  const [open, setOpen] = useState<{ ref: ContentRef; hit?: ContentSearchHit } | null>(null)
  const label = CONTENT_LABELS[server.type] ?? 'Mods'
  const noun = label === 'Plugins' ? 'plugins' : 'mods'
  const [available, setAvailable] = useState<{ source: ContentSource; label: string }[]>([])
  const [refreshKey, setRefreshKey] = useState(0)
  const [restartNeeded, setRestartNeeded] = useState(false)
  const [tab, setTab] = useState<'installed' | 'browse'>('installed')

  useEffect(() => {
    void api.contentSources(server.id).then(setAvailable, () => setAvailable([]))
  }, [server.id])
  useEffect(() => {
    if (server.status !== 'running') setRestartNeeded(false)
  }, [server.status])

  const installed = (restart: boolean) => {
    setRefreshKey((k) => k + 1)
    if (restart) setRestartNeeded(true)
  }

  // The ref is built once when opening, so ProjectDetail's effects don't re-run each render.
  const openProject = (ref: ContentRef, hit?: ContentSearchHit) => {
    savedScroll.current = findScroller(rootRef.current)?.scrollTop ?? 0
    setOpen({ ref, hit })
  }
  const closeProject = () => setOpen(null)

  // Restore the list's scroll once it is visible again.
  useLayoutEffect(() => {
    if (open) {
      const scroller = findScroller(rootRef.current)
      if (scroller) scroller.scrollTop = 0
    } else {
      const scroller = findScroller(rootRef.current)
      if (scroller) scroller.scrollTop = savedScroll.current
    }
  }, [open])

  return (
    <div ref={rootRef} className={`${readableClass} space-y-3 pb-2`}>
      {restartNeeded && server.status === 'running' && (
        <Notice tone="warn">Restart the server to use what you changed.</Notice>
      )}
      {open && (
        <ProjectDetail
          server={server}
          projectRef={open.ref}
          fallback={open.hit}
          onBack={closeProject}
          onChanged={(restart, ref) => {
            setLastInstalled({ ...ref })
            installed(restart)
          }}
        />
      )}
      <div className={open ? 'hidden' : ''}>
        {/* Both stay mounted, so filters and search results survive switching between them. */}
        <div className={tab === 'installed' || !available.length ? '' : 'hidden'}>
          <InstalledList
            server={server}
            title={label}
            noun={noun}
            refreshKey={refreshKey}
            onOpenProject={(ref) => openProject(ref)}
            onBrowse={available.length ? () => setTab('browse') : undefined}
          />
        </div>
        {available.length > 0 && (
          <div className={tab === 'browse' ? 'space-y-2' : 'hidden'}>
            <button
              type="button"
              className="flex items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-text"
              onClick={() => setTab('installed')}
            >
              <ArrowLeftIcon className="h-4 w-4" />
              Installed {noun}
            </button>
            <PageTitle title={`Add ${noun}`} />
            <BrowsePanel
              server={server}
              noun={noun}
              available={available}
              onOpen={(hit) => openProject({ source: hit.source, projectId: hit.projectId }, hit)}
              onInstalled={installed}
              installedRef={lastInstalled}
            />
          </div>
        )}
      </div>
    </div>
  )
}

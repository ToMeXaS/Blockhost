import { useEffect, useRef } from 'react'
import type { ServerView } from '../../../shared/types'
import { STATUS_DOT } from '../lib/format'
import { CloseIcon, PlusIcon } from './icons'
import { ServerIcon } from './ServerIcon'

export function ServerTabs({
  tabs,
  servers,
  activeId,
  onSelect,
  onClose,
  onAllServers
}: {
  tabs: string[]
  servers: ServerView[]
  activeId: string | null
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onAllServers: () => void
}) {
  const activeRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId])
  const open = tabs.flatMap((id) => servers.filter((s) => s.id === id))
  if (open.length === 0) return null
  return (
    <div className="flex shrink-0 items-end gap-1 overflow-x-auto border-b border-border-strong px-4 pt-2">
      <div role="tablist" aria-label="Open servers" className="flex items-end gap-1">
        {open.map((s) => {
          const active = s.id === activeId
          return (
            <div
              key={s.id}
              ref={active ? activeRef : undefined}
              role="tab"
              aria-selected={active}
              tabIndex={0}
              title={s.name}
              onClick={() => onSelect(s.id)}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault()
              }}
              onAuxClick={(e) => {
                if (e.button !== 1) return
                e.preventDefault()
                onClose(s.id)
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                onSelect(s.id)
              }}
              className={`group flex h-9 max-w-[220px] shrink-0 cursor-pointer items-center gap-2 rounded-t-btn px-3 text-[13px] font-medium transition-colors ${
                active ? 'bg-panel text-text' : 'text-muted hover:bg-panel/60 hover:text-text'
              }`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[s.status]}`} />
              <ServerIcon serverId={s.id} size={16} />
              <span className="truncate">{s.name}</span>
              <button
                type="button"
                aria-label={`Close ${s.name}`}
                title="Close tab"
                onClick={(e) => {
                  e.stopPropagation()
                  onClose(s.id)
                }}
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-faint transition-opacity hover:bg-panel-2 hover:text-text focus:opacity-100 ${
                  active ? '' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          )
        })}
      </div>
      <button
        type="button"
        aria-label="All servers"
        title="Open a server"
        onClick={onAllServers}
        className="mb-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-btn text-muted transition-colors hover:bg-panel hover:text-text"
      >
        <PlusIcon className="h-4 w-4" />
      </button>
    </div>
  )
}

import { useCopy } from '../hooks/useCopy'
import type { Section, SectionInfo } from '../lib/routes'
import { CopyIcon, FolderIcon } from './icons'

export function TabBar({
  tabs,
  active,
  contentUpdates,
  address,
  onSelect,
  onOpenFolder
}: {
  tabs: SectionInfo[]
  active: Section
  contentUpdates: number
  address: string
  onSelect: (section: Section) => void
  onOpenFolder: () => void
}) {
  const { copied, copy } = useCopy()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-card bg-panel/90 px-2 py-2 backdrop-blur">
      <nav aria-label="Server views" className="flex flex-wrap gap-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={active === t.id ? 'page' : undefined}
            onClick={() => onSelect(t.id)}
            className={`flex items-center gap-2 rounded-btn px-3.5 py-2 text-sm font-medium transition-colors ${
              active === t.id ? 'bg-nav-active text-accent' : 'text-text-2 hover:text-text'
            }`}
          >
            {t.label}
            {t.id === 'content' && contentUpdates > 0 && (
              <span className="rounded-sm bg-accent px-1.5 font-mono text-[11px] text-accent-ink">
                {contentUpdates}
              </span>
            )}
          </button>
        ))}
      </nav>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => copy(address)}
          className="flex items-center gap-2 rounded-btn px-3 py-2 text-sm font-medium text-text-2 transition-colors hover:text-text"
        >
          <CopyIcon className="h-4 w-4 text-accent" />
          {copied ? 'Copied' : 'Copy address'}
        </button>
        <button
          type="button"
          onClick={onOpenFolder}
          className="flex items-center gap-2 rounded-btn px-3 py-2 text-sm font-medium text-text-2 transition-colors hover:text-text"
        >
          <FolderIcon className="h-4 w-4 text-accent" />
          Open folder
        </button>
      </div>
    </div>
  )
}

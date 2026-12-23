import type { ServerType } from '../../../shared/types'
import { sectionsFor, type Section } from '../lib/routes'

/** The pages of the open server. The open one is underlined in the server's own colour. */
export function SectionTabs({
  type,
  section,
  contentUpdates,
  onSection
}: {
  type: ServerType
  section: Section
  /** Plugin or mod updates available for this server. */
  contentUpdates: number
  onSection: (section: Section) => void
}) {
  return (
    <nav aria-label="Server pages" className="flex gap-x-[18px] min-[1000px]:gap-x-[22px]">
      {sectionsFor(type).map((s) => {
        const open = s.id === section
        const updates = s.id === 'content' ? contentUpdates : 0
        return (
          <button
            key={s.id}
            type="button"
            aria-current={open ? 'page' : undefined}
            aria-label={
              updates > 0
                ? `${s.label}, ${updates} ${updates === 1 ? 'update' : 'updates'}`
                : undefined
            }
            onClick={() => onSection(s.id)}
            className={`relative -mb-px flex items-center gap-[7px] whitespace-nowrap border-b-[3px] pb-2 pt-2.5 font-medium transition-colors focus-visible:-outline-offset-2 ${
              open ? 'border-block text-text' : 'border-transparent text-muted hover:text-text'
            }`}
          >
            {s.label}
            {updates > 0 && (
              <span className="rounded-sm bg-accent px-[5px] text-[11px] leading-4 text-accent-ink">
                {updates}
              </span>
            )}
          </button>
        )
      })}
    </nav>
  )
}

import { inputClass } from '../../../components/ui'

export interface RailItem {
  id: string
  label: string
  /** Settings in it that match the search; undefined while nothing is searched for. */
  matches?: number
  /** Has changes that aren't saved yet. */
  dirty?: boolean
  danger?: boolean
}

export interface RailSection {
  label?: string
  items: RailItem[]
}

/** Search on top, then every group of settings. */
export function SettingsRail({
  query,
  onQuery,
  sections,
  active,
  onSelect
}: {
  query: string
  onQuery: (query: string) => void
  sections: RailSection[]
  /** Null while search results are shown instead of a group. */
  active: string | null
  onSelect: (id: string) => void
}) {
  return (
    <nav
      aria-label="Settings groups"
      className="flex w-[196px] shrink-0 flex-col overflow-y-auto pb-4 pr-1.5"
    >
      <div className="sticky top-0 z-10 bg-bg pb-2">
        <input
          type="search"
          className={inputClass}
          placeholder="Search all settings"
          aria-label="Search all settings"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onQuery('')}
        />
      </div>
      {sections.map((section, i) => (
        <div key={section.label ?? i} className="pt-2 first:pt-0">
          {section.label && (
            <h3 className="px-2.5 pb-1 text-xs font-medium text-muted">{section.label}</h3>
          )}
          <ul className="space-y-px">
            {section.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelect(item.id)}
                  aria-current={item.id === active ? 'true' : undefined}
                  className={`flex w-full items-center gap-2 rounded-btn px-2.5 py-[5px] text-left transition-colors focus-visible:-outline-offset-2 ${
                    item.id === active ? 'bg-panel font-medium' : 'hover:bg-panel'
                  } ${
                    item.danger
                      ? 'text-danger'
                      : item.id === active
                        ? 'text-text'
                        : item.matches === 0
                          ? 'text-muted'
                          : 'text-text-2'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate" title={item.label}>
                    {item.label}
                  </span>
                  {item.dirty && (
                    <span
                      role="img"
                      aria-label="Unsaved changes"
                      title="Unsaved changes"
                      className="h-2 w-2 shrink-0 bg-mark"
                    />
                  )}
                  {item.matches !== undefined && item.matches > 0 && (
                    <span className="shrink-0 rounded-sm bg-raise px-1.5 text-xs leading-[18px] text-text-2">
                      {item.matches}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}

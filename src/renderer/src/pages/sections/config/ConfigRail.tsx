import { useEffect, useState } from 'react'
import { inputClass } from '../../../components/ui'

export interface RailItem {
  id: string
  label: string
  count?: number
}

export function scrollToSection(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/** Id of the first section whose top is in the upper part of the viewport. */
export function useScrollSpy(ids: string[]): string | undefined {
  const [active, setActive] = useState<string>()
  const key = ids.join('|')
  useEffect(() => {
    const visible = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id)
          else visible.delete(entry.target.id)
        }
        const first = ids.find((id) => visible.has(id))
        if (first) setActive(first)
      },
      { rootMargin: '0px 0px -60% 0px' }
    )
    for (const id of ids) {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
    // ids is captured through key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return active && ids.includes(active) ? active : ids[0]
}

export function ConfigRail({
  query = '',
  onQuery,
  placeholder,
  items,
  active,
  onSelect
}: {
  query?: string
  /** Shows a search field above the list. */
  onQuery?: (query: string) => void
  placeholder?: string
  items: RailItem[]
  active: string | undefined
  onSelect: (id: string) => void
}) {
  // The last sections can't scroll to the top, so a clicked one stays marked until the next scroll.
  const [picked, setPicked] = useState<string | null>(null)
  useEffect(() => {
    if (picked === null) return
    const clear = () => setPicked(null)
    window.addEventListener('wheel', clear, { passive: true })
    window.addEventListener('keydown', clear)
    return () => {
      window.removeEventListener('wheel', clear)
      window.removeEventListener('keydown', clear)
    }
  }, [picked])
  const current = picked ?? active

  return (
    <nav className="sticky top-2 space-y-3 self-start" aria-label="Sections">
      {onQuery && (
        <input
          type="search"
          className={inputClass}
          placeholder={placeholder}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      )}
      <ul className="space-y-0.5">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => {
                setPicked(item.id)
                onSelect(item.id)
              }}
              aria-current={item.id === current ? 'true' : undefined}
              className={`flex w-full items-center justify-between gap-2 rounded-btn px-2.5 py-1.5 text-left text-[13px] focus-visible:-outline-offset-2 transition-colors ${
                item.id === current
                  ? 'bg-nav-active font-medium text-text'
                  : 'text-muted hover:bg-panel-2/60 hover:text-text'
              }`}
            >
              <span className="truncate">{item.label}</span>
              {item.count !== undefined && (
                <span className="shrink-0 text-xs text-faint">{item.count}</span>
              )}
            </button>
          </li>
        ))}
        {items.length === 0 && <li className="px-2.5 py-1.5 text-xs text-faint">No matches</li>}
      </ul>
    </nav>
  )
}

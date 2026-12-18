import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'

export type ContextMenuEntry =
  | 'divider'
  | { label: string; onSelect: () => void; icon?: ReactNode; danger?: boolean; disabled?: boolean }

/** Same floating panel as Menu and Select in ui.tsx. */
const PANEL =
  'fixed z-50 min-w-[200px] rounded-btn border border-border-strong bg-panel p-1 shadow-xl shadow-black/40'

/**
 * A themed menu opened at a point (right-click) rather than under a button. Focus moves to the
 * first item; arrows, Home/End and Enter work like a menu. Escape, an outside click, scrolling,
 * resizing or choosing an item closes it.
 */
export function ContextMenu({
  x,
  y,
  label,
  items,
  onClose
}: {
  x: number
  y: number
  label: string
  items: ContextMenuEntry[]
  /** `refocus`: hand focus back to where the menu was opened from (Escape, Tab). */
  onClose: (refocus: boolean) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties | null>(null)

  const buttons = () =>
    [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])].filter(
      (b) => !b.disabled
    )

  // Kept on screen: flipped left/up when it would run past the window's edge.
  useLayoutEffect(() => {
    const menu = ref.current
    if (!menu) return
    const margin = 8
    const { offsetWidth: w, offsetHeight: h } = menu
    const left = x + w > window.innerWidth - margin ? Math.max(margin, x - w) : x
    const top = y + h > window.innerHeight - margin ? Math.max(margin, y - h) : y
    setPos({ left, top })
  }, [x, y])

  // Once placed: a hidden (still measuring) menu can't take focus.
  const placed = pos !== null
  useEffect(() => {
    if (placed) buttons()[0]?.focus({ preventScroll: true })
  }, [placed])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose(false)
    }
    const close = () => onClose(false)
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      style={pos ?? { left: x, top: y, visibility: 'hidden' }}
      className={PANEL}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const list = buttons()
        const at = list.indexOf(document.activeElement as HTMLButtonElement)
        const go = (i: number) => list[(i + list.length) % list.length]?.focus()
        if (e.key === 'ArrowDown') go(at + 1)
        else if (e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1)
        else if (e.key === 'Home') go(0)
        else if (e.key === 'End') go(-1)
        else if (e.key === 'Escape' || e.key === 'Tab') onClose(true)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {items.map((item, i) =>
        item === 'divider' ? (
          <div key={`divider-${i}`} role="separator" className="my-1 h-px bg-border-soft" />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              onClose(false)
              item.onSelect()
            }}
            className={`flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-left text-sm transition-colors outline-none hover:bg-panel-2 focus-visible:bg-panel-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent ${item.danger ? 'text-danger' : 'text-text-2'}`}
          >
            {item.icon && (
              <span className="flex h-4 w-4 shrink-0 items-center justify-center [&>svg]:h-4 [&>svg]:w-4">
                {item.icon}
              </span>
            )}
            <span className="truncate">{item.label}</span>
          </button>
        )
      )}
    </div>,
    document.body
  )
}

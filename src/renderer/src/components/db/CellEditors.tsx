import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent
} from 'react'
import { createPortal } from 'react-dom'
import { editorRows, editorSeed } from '../../lib/cellEdit'
import { inputClass } from '../ui'

/**
 * How an edit ended: cancelled, Set NULL, or with the editor's text (`typed`: whether the user
 * changed it at all, see shouldStage). `refocus`: put focus back on the cell (keyboard
 * endings, not clicking away). `move`: Tab / Shift+Tab, continue with the next / previous
 * editable cell in the row.
 */
export type EditEnd = { refocus: boolean; move?: 1 | -1 } & (
  | { how: 'cancel' }
  | { how: 'null' }
  | { how: 'enter' | 'blur' | 'tab'; text: string; typed: boolean }
)

/** Runs `onEnd` once: Enter, Escape and the blur that follows them all try to end the edit. */
function useEndOnce(onEnd: (end: EditEnd) => void) {
  const ended = useRef(false)
  return (end: EditEnd) => {
    if (ended.current) return
    ended.current = true
    onEnd(end)
  }
}

/**
 * A one-line input laid over the cell (the cell keeps its text underneath, so its width
 * doesn't change). Enter or leaving applies, Escape cancels, Tab moves to the next cell.
 */
export function InlineEditor({
  column,
  start,
  onEnd
}: {
  column: string
  /** The value being edited: null for NULL or an unset draft column. */
  start: string | null
  onEnd: (end: EditEnd) => void
}) {
  const [text, setText] = useState(editorSeed(start))
  const typed = useRef(false)
  const ref = useRef<HTMLInputElement>(null)
  const end = useEndOnce(onEnd)

  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    ref.current?.select()
  }, [])

  return (
    <input
      ref={ref}
      className="absolute inset-0 z-[1] w-full min-w-0 bg-sidebar px-3 font-mono text-[13px] text-text shadow-[inset_0_0_0_2px_var(--color-accent)] outline-none"
      value={text}
      aria-label={`New value for ${column}`}
      onChange={(e) => {
        typed.current = true
        setText(e.target.value)
      }}
      onKeyDown={(e) => {
        // Enter that confirms an IME composition belongs to the composition.
        if (e.nativeEvent.isComposing) return
        const typedNow = typed.current
        if (e.key === 'Enter') end({ how: 'enter', text, typed: typedNow, refocus: true })
        else if (e.key === 'Escape') end({ how: 'cancel', refocus: true })
        else if (e.key === 'Tab')
          end({ how: 'tab', text, typed: typedNow, refocus: false, move: e.shiftKey ? -1 : 1 })
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
      onBlur={() => end({ how: 'blur', text, typed: typed.current, refocus: false })}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    />
  )
}

/**
 * A floating textarea over the cell for long or multi-line values, seeded with the full value.
 * Enter adds a line, Ctrl+Enter applies, Escape cancels, leaving applies.
 */
export function ExpandedEditor({
  anchor,
  column,
  nullable,
  start,
  onEnd
}: {
  /** The cell being edited; the editor follows it when the page or grid scrolls. */
  anchor: HTMLElement
  column: string
  nullable: boolean
  start: string | null
  onEnd: (end: EditEnd) => void
}) {
  // Seeded as the textarea will hold it (LF line breaks), so an untouched editor matches.
  const [text, setText] = useState(editorSeed(start))
  const typed = useRef(false)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLTextAreaElement>(null)
  const end = useEndOnce(onEnd)

  useLayoutEffect(() => {
    const place = () => {
      const el = box.current
      if (!el) return
      const cell = anchor.getBoundingClientRect()
      // Scrolled out of the grid's view (under its sticky header or past an edge): cancel.
      const grid = anchor.closest('.grid-scroll')?.getBoundingClientRect()
      const headerBottom = anchor
        .closest('table')
        ?.querySelector('thead')
        ?.getBoundingClientRect().bottom
      if (
        grid &&
        (cell.bottom <= (headerBottom ?? grid.top) ||
          cell.top >= grid.bottom ||
          cell.right <= grid.left ||
          cell.left >= grid.right)
      ) {
        end({ how: 'cancel', refocus: false })
        return
      }
      const margin = 8
      const width = Math.min(560, Math.max(320, cell.width))
      const left = Math.min(Math.max(margin, cell.left), window.innerWidth - margin - width)
      // Over the cell; nudged up when it would run past the bottom of the window.
      const top = Math.max(
        margin,
        Math.min(cell.top, window.innerHeight - margin - el.offsetHeight)
      )
      setPos({ left, top, width })
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `end` runs once; placement follows the cell.
  }, [anchor])

  // Once placed: while it's still being measured it's hidden, and can't take focus.
  const placed = pos !== null
  useEffect(() => {
    if (!placed) return
    ref.current?.focus({ preventScroll: true })
    ref.current?.select()
  }, [placed])

  // Moving between the textarea and "Set NULL" keeps the editor open; leaving it applies.
  const onBlur = (e: FocusEvent) => {
    if (e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget)) return
    end({ how: 'blur', text, typed: typed.current, refocus: false })
  }

  return createPortal(
    <div
      ref={box}
      style={pos ?? { visibility: 'hidden', left: 0, top: 0 }}
      className="fixed z-40 space-y-1.5 rounded-btn border border-accent bg-panel p-1.5 shadow-xl shadow-black/40"
      onKeyDown={(e) => {
        if (e.key === 'Escape') end({ how: 'cancel', refocus: true })
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing)
          end({ how: 'enter', text, typed: typed.current, refocus: true })
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <textarea
        ref={ref}
        className={`${inputClass} block resize-y font-mono text-[13px] leading-5`}
        rows={editorRows(text)}
        value={text}
        aria-label={`New value for ${column}`}
        onChange={(e) => {
          typed.current = true
          setText(e.target.value)
        }}
        onBlur={onBlur}
      />
      <div className="flex items-center justify-between gap-2 px-1">
        {nullable ? (
          <button
            type="button"
            className="rounded-sm px-1 text-xs text-muted transition-colors hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            // Keeps the textarea from applying its text on blur before NULL is staged.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => end({ how: 'null', refocus: true })}
            onBlur={onBlur}
          >
            Set NULL
          </button>
        ) : (
          <span />
        )}
        <span className="text-[11px] text-faint">Ctrl+Enter to apply · Esc to cancel</span>
      </div>
    </div>,
    document.body
  )
}

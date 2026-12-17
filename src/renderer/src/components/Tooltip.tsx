import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { placeTooltip } from '../lib/placement'
import { tipAria } from '../lib/tooltip'

const SHOW_DELAY_MS = 400

type Reason = 'hover' | 'focus'

/** An element whose native tooltip is suppressed while the pointer or focus is on it. */
interface Active {
  /** Its `title`, held off the element so Chromium doesn't show its own tooltip. */
  title: string | null
  /** The aria-label we added because it had no name of its own. */
  addedLabel: string | null
  reasons: Set<Reason>
}

interface Tip {
  el: HTMLElement
  text: string
}

function ownName(el: HTMLElement) {
  return {
    label: el.getAttribute('aria-label'),
    labelledBy: el.hasAttribute('aria-labelledby'),
    text: el.textContent ?? ''
  }
}

function hasTip(el: HTMLElement): boolean {
  return !!el.getAttribute('title')?.trim() || !!el.dataset.tip?.trim()
}

/**
 * Replaces native hover tooltips app-wide with themed ones. Any HTML element with a `title`
 * (or `data-tip`) gets a styled bubble instead. Mount once near the app root.
 *
 * The `title` is only lifted off an element while it's hovered or focused, then put back, so
 * React stays the owner of the attribute: a title it changes or removes meanwhile is tracked.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    const active = new Map<HTMLElement, Active>()
    let hoverEl: HTMLElement | null = null
    let focusEl: HTMLElement | null = null
    let shown: HTMLElement | null = null
    let timer: number | undefined

    const textOf = (el: HTMLElement) =>
      (el.dataset.tip?.trim() ? el.dataset.tip : active.get(el)?.title) ?? ''

    const show = (el: HTMLElement) => {
      window.clearTimeout(timer)
      const text = textOf(el)
      if (!el.isConnected || !text.trim()) return
      shown = el
      setTip({ el, text })
    }
    const hide = () => {
      window.clearTimeout(timer)
      if (!shown) return
      shown = null
      setTip(null)
    }

    const setAddedLabel = (el: HTMLElement, entry: Active) => {
      if (entry.addedLabel !== null && el.getAttribute('aria-label') === entry.addedLabel) {
        el.removeAttribute('aria-label')
      }
      entry.addedLabel = null
      const text = textOf(el)
      if (text.trim() && tipAria(ownName(el), text) === 'label') {
        el.setAttribute('aria-label', text)
        entry.addedLabel = text
      }
    }

    // React re-sets `title` when its value changes (e.g. "Copy" → "Copied" on click): lift it
    // off again and follow the new text.
    const observer = new MutationObserver((records) => {
      for (const { target } of records) {
        const el = target as HTMLElement
        const entry = active.get(el)
        const title = el.getAttribute('title')
        if (!entry || title === null) continue
        entry.title = title
        // Past the override below, which would read this as React dropping the title.
        Element.prototype.removeAttribute.call(el, 'title')
        setAddedLabel(el, entry)
        if (shown === el) show(el)
      }
    })

    const activate = (el: HTMLElement, reason: Reason) => {
      let entry = active.get(el)
      if (!entry) {
        const created: Active = {
          title: el.getAttribute('title'),
          addedLabel: null,
          reasons: new Set()
        }
        entry = created
        active.set(el, created)
        el.removeAttribute('title')
        // React removes a title that becomes undefined; it's already off the element, so note
        // it here or the old text would be put back.
        el.removeAttribute = function (name: string) {
          if (name.toLowerCase() === 'title') created.title = null
          return Element.prototype.removeAttribute.call(this, name)
        }
        observer.observe(el, { attributes: true, attributeFilter: ['title'] })
        setAddedLabel(el, created)
      }
      entry.reasons.add(reason)
    }

    const deactivate = (el: HTMLElement, reason: Reason) => {
      const entry = active.get(el)
      if (!entry) return
      entry.reasons.delete(reason)
      if (entry.reasons.size) return
      active.delete(el)
      delete (el as { removeAttribute?: unknown }).removeAttribute
      if (entry.addedLabel !== null && el.getAttribute('aria-label') === entry.addedLabel) {
        el.removeAttribute('aria-label')
      }
      if (entry.title !== null) el.setAttribute('title', entry.title)
      if (shown === el) hide()
    }

    /** The nearest HTML element (not SVG) at or above `start` that carries a tooltip. */
    const findTarget = (start: EventTarget | null): HTMLElement | null => {
      for (let n = start instanceof Element ? start : null; n; n = n.parentElement) {
        if (n instanceof HTMLElement && (active.has(n) || hasTip(n))) return n
      }
      return null
    }

    const onPointerOver = (e: PointerEvent) => {
      const el = findTarget(e.target)
      if (el === hoverEl) return
      if (hoverEl) deactivate(hoverEl, 'hover')
      window.clearTimeout(timer)
      hoverEl = el
      if (!el) return
      activate(el, 'hover')
      if (shown !== el) timer = window.setTimeout(() => show(el), SHOW_DELAY_MS)
    }
    const onPointerOut = (e: PointerEvent) => {
      if (!hoverEl) return
      if (e.relatedTarget instanceof Node && hoverEl.contains(e.relatedTarget)) return
      const el = hoverEl
      hoverEl = null
      window.clearTimeout(timer)
      if (shown === el) hide()
      deactivate(el, 'hover')
    }
    const onFocusIn = (e: FocusEvent) => {
      const el = findTarget(e.target)
      if (el === focusEl) return
      if (focusEl) deactivate(focusEl, 'focus')
      focusEl = el
      if (!el) return
      activate(el, 'focus')
      // Straight away for keyboard focus; a click's focus shows nothing (the press hides it).
      if (el.matches(':focus-visible')) show(el)
    }
    const onFocusOut = () => {
      if (!focusEl) return
      const el = focusEl
      focusEl = null
      if (shown === el) hide()
      deactivate(el, 'focus')
    }

    document.addEventListener('pointerover', onPointerOver)
    document.addEventListener('pointerout', onPointerOut)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    document.addEventListener('mousedown', hide, true)
    document.addEventListener('keydown', hide, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('blur', hide)
    return () => {
      document.removeEventListener('pointerover', onPointerOver)
      document.removeEventListener('pointerout', onPointerOut)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      document.removeEventListener('mousedown', hide, true)
      document.removeEventListener('keydown', hide, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('blur', hide)
      window.clearTimeout(timer)
      observer.disconnect()
      for (const [el, entry] of active) {
        entry.reasons.clear()
        entry.reasons.add('hover')
        deactivate(el, 'hover')
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (!tip || !bubbleRef.current) {
      setPos(null)
      return
    }
    const { offsetWidth: width, offsetHeight: height } = bubbleRef.current
    setPos(
      placeTooltip(
        tip.el.getBoundingClientRect(),
        { width, height },
        { width: window.innerWidth, height: window.innerHeight }
      )
    )
  }, [tip])

  // A named element keeps its name; the tip becomes its description while it's showing.
  useEffect(() => {
    if (!tip || tipAria(ownName(tip.el), tip.text) !== 'describe') return
    const { el } = tip
    const before = el.getAttribute('aria-describedby')
    el.setAttribute('aria-describedby', before ? `${before} ${id}` : id)
    return () => {
      const rest = (el.getAttribute('aria-describedby') ?? '')
        .split(/\s+/)
        .filter((t) => t && t !== id)
      if (rest.length) el.setAttribute('aria-describedby', rest.join(' '))
      else el.removeAttribute('aria-describedby')
    }
  }, [tip, id])

  if (!tip) return null
  return createPortal(
    <div
      ref={bubbleRef}
      id={id}
      role="tooltip"
      style={pos ?? { top: 0, left: 0, visibility: 'hidden' }}
      className="pointer-events-none fixed z-[70] line-clamp-8 max-w-[320px] whitespace-pre-wrap break-words rounded-btn border border-border-strong bg-panel-2 px-2.5 py-1.5 text-xs text-text shadow-lg"
    >
      {tip.text}
    </div>,
    document.body
  )
}

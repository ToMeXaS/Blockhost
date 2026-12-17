import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { placeTooltip } from '../lib/placement'
import { tipAria, type OwnName } from '../lib/tooltip'

const SHOW_DELAY_MS = 400

/** Why a title is lifted: the element is hovered or focused, or a descendant is ("cover"). */
type Primary = 'hover' | 'focus'
type Reason = Primary | `cover-${Primary}`

/** An element whose native tooltip is suppressed while the pointer or focus is on it. */
interface Active {
  /** Its `title`, held off the element so Chromium doesn't show its own tooltip. */
  title: string | null
  /** The aria attribute we set so screen readers keep the title's text meanwhile. */
  added: { attr: 'aria-label' | 'aria-description'; text: string } | null
  reasons: Set<Reason>
}

interface Tip {
  el: HTMLElement
  text: string
}

function ownName(el: HTMLElement): OwnName {
  return {
    label: el.getAttribute('aria-label'),
    labelledBy: el.hasAttribute('aria-labelledby'),
    described: el.hasAttribute('aria-describedby') || el.hasAttribute('aria-description'),
    // innerText, not textContent: a label hidden with display:none (the narrow sidebar's nav
    // labels) isn't a name.
    text: el.innerText ?? ''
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

  useEffect(() => {
    const active = new Map<HTMLElement, Active>()
    const current: Record<Primary, HTMLElement | null> = { hover: null, focus: null }
    // Titled ancestors of the hovered/focused element, lifted too so Chromium can't fall back
    // to showing theirs.
    const covers: Record<Primary, HTMLElement[]> = { hover: [], focus: [] }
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

    const clearAria = (el: HTMLElement, entry: Active) => {
      if (entry.added && el.getAttribute(entry.added.attr) === entry.added.text) {
        el.removeAttribute(entry.added.attr)
      }
      entry.added = null
    }
    // Set synchronously with lifting the title, so a screen reader never meets the element
    // without the title's text (as its name, or as its description).
    const applyAria = (el: HTMLElement, entry: Active) => {
      clearAria(el, entry)
      const text = textOf(el)
      if (!text.trim()) return
      const mode = tipAria(ownName(el), text)
      if (mode === 'none') return
      const attr = mode === 'label' ? 'aria-label' : 'aria-description'
      el.setAttribute(attr, text)
      entry.added = { attr, text }
    }

    // React re-sets `title` when its value changes (e.g. "Copy" → "Copied" on click): lift it
    // off again and follow the new text.
    const titles = new MutationObserver((records) => {
      for (const { target } of records) {
        const el = target as HTMLElement
        const entry = active.get(el)
        const title = el.getAttribute('title')
        if (!entry || title === null) continue
        entry.title = title
        // Past the override below, which would read this as React dropping the title.
        Element.prototype.removeAttribute.call(el, 'title')
        applyAria(el, entry)
        if (shown === el) show(el)
      }
    })

    const activate = (el: HTMLElement, reason: Reason) => {
      let entry = active.get(el)
      if (!entry) {
        const created: Active = { title: el.getAttribute('title'), added: null, reasons: new Set() }
        entry = created
        active.set(el, created)
        el.removeAttribute('title')
        // React removes a title that becomes undefined; it's already off the element, so note
        // it here or the old text would be put back.
        el.removeAttribute = function (name: string) {
          if (name.toLowerCase() === 'title') created.title = null
          return Element.prototype.removeAttribute.call(this, name)
        }
        titles.observe(el, { attributes: true, attributeFilter: ['title'] })
        applyAria(el, created)
      }
      entry.reasons.add(reason)
    }

    const restore = (el: HTMLElement, entry: Active) => {
      active.delete(el)
      delete (el as { removeAttribute?: unknown }).removeAttribute
      clearAria(el, entry)
      if (entry.title !== null) el.setAttribute('title', entry.title)
      if (shown === el) hide()
    }
    const deactivate = (el: HTMLElement, reason: Reason) => {
      const entry = active.get(el)
      if (!entry) return
      entry.reasons.delete(reason)
      if (!entry.reasons.size) restore(el, entry)
    }

    const engage = (el: HTMLElement, reason: Primary) => {
      current[reason] = el
      activate(el, reason)
      for (let n = el.parentElement; n; n = n.parentElement) {
        if (active.has(n) || n.hasAttribute('title')) {
          activate(n, `cover-${reason}`)
          covers[reason].push(n)
        }
      }
    }
    const release = (reason: Primary) => {
      const el = current[reason]
      if (!el) return
      current[reason] = null
      if (shown === el) hide()
      deactivate(el, reason)
      for (const n of covers[reason]) deactivate(n, `cover-${reason}`)
      covers[reason] = []
    }

    // An element can disappear under the pointer or focus (a row deleted, a dialog closed)
    // without pointerout/focusout: drop its bubble.
    const removals = new MutationObserver(() => {
      if (shown && !shown.isConnected) hide()
      if (current.hover && !current.hover.isConnected) release('hover')
      if (current.focus && !current.focus.isConnected) release('focus')
    })

    /** The nearest HTML element (not SVG) at or above `start` that carries a tooltip. */
    const findTarget = (start: EventTarget | null): HTMLElement | null => {
      for (let n = start instanceof Element ? start : null; n; n = n.parentElement) {
        if (n instanceof HTMLElement && (active.has(n) || hasTip(n))) return n
      }
      return null
    }

    const onPointerOver = (e: PointerEvent) => {
      const el = findTarget(e.target)
      if (el === current.hover) return
      window.clearTimeout(timer)
      release('hover')
      if (!el) return
      engage(el, 'hover')
      if (shown !== el) timer = window.setTimeout(() => show(el), SHOW_DELAY_MS)
    }
    const onPointerOut = (e: PointerEvent) => {
      const el = current.hover
      if (!el || (e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) return
      window.clearTimeout(timer)
      release('hover')
    }
    const onFocusIn = (e: FocusEvent) => {
      const el = findTarget(e.target)
      if (el === current.focus) return
      release('focus')
      if (!el) return
      engage(el, 'focus')
      // Straight away for keyboard focus; a click's focus shows nothing (the press hides it).
      if (el.matches(':focus-visible')) show(el)
    }
    const onFocusOut = () => release('focus')

    document.addEventListener('pointerover', onPointerOver)
    document.addEventListener('pointerout', onPointerOut)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    document.addEventListener('mousedown', hide, true)
    document.addEventListener('keydown', hide, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('blur', hide)
    removals.observe(document.body, { childList: true, subtree: true })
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
      titles.disconnect()
      removals.disconnect()
      for (const [el, entry] of active) restore(el, entry)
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

  if (!tip) return null
  return createPortal(
    <div
      ref={bubbleRef}
      role="tooltip"
      style={pos ?? { top: 0, left: 0, visibility: 'hidden' }}
      className="pointer-events-none fixed z-[70] line-clamp-8 max-w-[320px] whitespace-pre-wrap break-words rounded-btn border border-border-strong bg-panel-2 px-2.5 py-1.5 text-xs text-text shadow-lg"
    >
      {tip.text}
    </div>,
    document.body
  )
}

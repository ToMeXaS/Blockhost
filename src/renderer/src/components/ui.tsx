import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type CSSProperties,
  type ReactNode,
  type TdHTMLAttributes,
  type ThHTMLAttributes
} from 'react'
import { createPortal } from 'react-dom'
import { SERVER_TYPE_LABELS, type ServerStatus, type ServerView } from '../../../shared/types'
import { STATUS_DOT, STATUS_LABEL } from '../lib/format'
import { clampIndex, edgeIndex, moveIndex, typeAheadIndex } from '../lib/listbox'
import { DROPDOWN_MAX_HEIGHT, placeDropdown } from '../lib/placement'
import { CheckIcon, ChevronDownIcon } from './icons'

/** Side padding shared by the server header and every page, so their edges line up. */
export const pageClass = 'w-full px-5 py-4'

/** Width for pages of settings and lists, so a row's label and control stay close together. */
export const readableClass = 'max-w-[960px]'

type Variant = 'primary' | 'secondary' | 'danger' | 'danger-solid' | 'ghost'
type Size = 'sm' | 'md'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink enabled:hover:bg-accent-hover',
  secondary: 'border border-border-strong text-text enabled:hover:bg-panel-2',
  /** Starts something destructive; the dialog that carries it out uses danger-solid. */
  danger: 'border border-border-strong text-danger enabled:hover:bg-bad-bg',
  'danger-solid': 'bg-stop-bg text-white enabled:hover:bg-stop-hover',
  ghost: 'text-text-2 enabled:hover:bg-panel-2 enabled:hover:text-text'
}

const SIZES: Record<Size, string> = {
  sm: 'h-7 px-2.5 text-[13px]',
  md: 'h-8 px-3 text-sm'
}

/** A square icon-only button that matches a medium Button. */
export const iconButtonClass =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-btn border border-border-strong text-text-2 transition-colors enabled:hover:bg-panel-2 enabled:hover:text-text disabled:cursor-not-allowed disabled:opacity-50'

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-btn font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${SIZES[size]} ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  )
}

export const inputClass =
  'w-full rounded-btn border border-border-strong bg-sidebar px-2.5 py-[5px] text-sm text-text outline-none transition-colors placeholder:text-faint focus:border-mark disabled:opacity-50'

export function Field({
  label,
  hint,
  children
}: {
  label: string
  hint?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-[13px] font-medium text-text-2">{label}</div>
      {children}
      {hint && <div className="text-xs text-faint">{hint}</div>}
    </div>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-btn border border-bad-border bg-bad-bg px-3 py-2 text-sm text-danger">
      {children}
    </p>
  )
}

const NOTICE_TONES = {
  ok: 'border-ok-border bg-ok-bg text-ok-text',
  warn: 'border-warn-border bg-warn-bg text-warn',
  danger: 'border-bad-border bg-bad-bg text-danger',
  info: 'border-border bg-panel text-text-2'
} as const

export function Notice({
  tone,
  children
}: {
  tone: keyof typeof NOTICE_TONES
  children: ReactNode
}) {
  return (
    <div className={`rounded-btn border px-3 py-2 text-sm ${NOTICE_TONES[tone]}`}>{children}</div>
  )
}

/** A section of a page: a rule and a title, then its content. No box of its own. */
export function Card({
  title,
  description,
  actions,
  className = '',
  children
}: {
  title?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  className?: string
  children?: ReactNode
}) {
  return (
    <section
      className={`${title || actions ? 'border-t border-border-soft pt-4' : ''} ${className}`}
    >
      {(title || actions) && (
        <div className="mb-3 flex shrink-0 items-start justify-between gap-3">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-text">{title}</h2>}
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  )
}

/** The title row a page starts with; its main action sits on the right. */
export function PageTitle({
  title,
  description,
  actions
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold leading-6 text-text">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Tabs under a page title or inside a panel: plain words, the open one underlined. */
export const tabClass = (active: boolean): string =>
  `-mb-px inline-flex items-center gap-2 border-b-2 py-2 transition-colors focus-visible:-outline-offset-2 ${
    active ? 'border-mark text-text' : 'border-transparent text-muted hover:text-text'
  }`

/** What a list says when it has nothing in it, and what to do about it. */
export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 py-2">
      <p className="max-w-[60ch] text-sm text-muted">{children}</p>
      {action}
    </div>
  )
}

/** The small square in front of a server's name or state. */
export function StatusMark({ className }: { className: string }) {
  return <span aria-hidden="true" className={`h-2 w-2 shrink-0 ${className}`} />
}

const STATUS_TEXT: Record<ServerStatus, string> = {
  running: 'text-ok-text',
  starting: 'text-warn',
  stopping: 'text-warn',
  stopped: 'text-danger',
  crashed: 'text-danger'
}

export function StatusText({ status }: { status: ServerStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-[7px] whitespace-nowrap text-[13px] font-medium ${STATUS_TEXT[status]}`}
    >
      <StatusMark className={STATUS_DOT[status]} />
      {STATUS_LABEL[status]}
    </span>
  )
}

const BADGE_TONES = {
  neutral: 'border-border bg-panel-2 text-text-2',
  accent: 'border-ok-border bg-ok-bg text-ok-text',
  info: 'border-info-border bg-info-bg text-info',
  warn: 'border-warn-border bg-warn-bg text-warn',
  danger: 'border-bad-border bg-bad-bg text-danger'
} as const

export function Badge({
  tone = 'neutral',
  mono = false,
  children
}: {
  tone?: keyof typeof BADGE_TONES
  mono?: boolean
  children: ReactNode
}) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-sm border px-1.5 text-xs leading-[18px] ${mono ? 'font-mono' : ''} ${BADGE_TONES[tone]}`}
    >
      {children}
    </span>
  )
}

export function TypeBadge({ server }: { server: Pick<ServerView, 'type' | 'mcVersion'> }) {
  return (
    <Badge mono>
      {SERVER_TYPE_LABELS[server.type]} {server.mcVersion}
    </Badge>
  )
}

export function Switch({
  checked,
  onChange,
  disabled,
  label,
  id
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  label: string
  id?: string
}) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full align-middle transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-accent' : 'bg-border-strong'
      }`}
    >
      <span
        className={`h-3.5 w-3.5 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string
  options: { value: T; label: ReactNode }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex h-8 items-stretch rounded-btn border border-border-strong p-0.5"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-[3px] px-2.5 text-[13px] font-medium transition-colors ${
            o.value === value ? 'bg-nav-active text-text' : 'text-muted hover:text-text'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">{children}</table>
    </div>
  )
}

/** `plain` keeps the header text as written (for names such as database columns). */
export function Th({
  className = '',
  plain = false,
  ...props
}: ThHTMLAttributes<HTMLTableCellElement> & { plain?: boolean }) {
  return (
    <th
      className={`border-b border-border-soft px-2 py-1.5 text-left text-[13px] font-medium text-muted ${plain ? 'font-mono' : ''} ${className}`}
      {...props}
    />
  )
}

export function Td({ className = '', ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={`border-b border-border-soft px-2 py-2 text-text-2 ${className}`} {...props} />
  )
}

/** Row class: hover tint and no border under the last row. */
export const trClass = 'transition-colors hover:bg-panel [&:last-child>td]:border-b-0'

/** The floating panel shared by Menu and Select popups. */
const POPUP_PANEL =
  'fixed z-50 rounded-btn border border-border bg-panel p-1 shadow-xl shadow-black/40'

export type MenuEntry =
  | 'divider'
  | {
      label: string
      onSelect: () => void
      icon?: ReactNode
      hint?: ReactNode
      disabled?: boolean
      danger?: boolean
      selected?: boolean
    }

export function Menu({
  label,
  button,
  buttonClassName = '',
  items,
  align = 'left'
}: {
  label: string
  button: ReactNode
  buttonClassName?: string
  items: MenuEntry[]
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!buttonRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    // The menu is pinned to where the button was, so it would drift if anything scrolled.
    const close = () => setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  // Rendered into <body> with fixed coordinates so scrolling or overflow-clipped parents
  // (tables, the sidebar) can't cut it off. Opens upwards when there's no room below.
  useLayoutEffect(() => {
    if (!open || !buttonRef.current || !menuRef.current) {
      setPos(null)
      return
    }
    const anchor = buttonRef.current.getBoundingClientRect()
    const { offsetWidth: width, offsetHeight: height } = menuRef.current
    const gap = 4
    const margin = 8
    const fitsBelow = anchor.bottom + gap + height <= window.innerHeight - margin
    const top = fitsBelow ? anchor.bottom + gap : Math.max(margin, anchor.top - gap - height)
    const left = align === 'right' ? anchor.right - width : anchor.left
    setPos({ top, left: Math.min(Math.max(margin, left), window.innerWidth - margin - width) })
  }, [open, align])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={buttonClassName}
      >
        {button}
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={pos ?? { top: 0, left: 0, visibility: 'hidden' }}
            className={`${POPUP_PANEL} min-w-[220px]`}
          >
            {items.map((item, i) =>
              item === 'divider' ? (
                <div key={`divider-${i}`} role="separator" className="my-1 h-px bg-border-soft" />
              ) : (
                <button
                  key={`${i}-${item.label}`}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  onClick={() => {
                    setOpen(false)
                    item.onSelect()
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left text-sm transition-colors hover:bg-panel-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent ${
                    item.danger ? 'text-danger' : item.selected ? 'text-text' : 'text-text-2'
                  }`}
                >
                  {item.icon && (
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center [&>svg]:h-4 [&>svg]:w-4">
                      {item.icon}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{item.label}</span>
                    {item.hint && (
                      <span className="block truncate text-xs text-faint">{item.hint}</span>
                    )}
                  </span>
                </button>
              )
            )}
          </div>,
          document.body
        )}
    </>
  )
}

export interface SelectOption<T extends string> {
  value: T
  label: ReactNode
  hint?: ReactNode
  disabled?: boolean
}

const SELECT_SIZES = { sm: 'h-7 px-2.5 text-[13px]', md: 'h-8 px-2.5 text-sm' } as const
const TYPE_AHEAD_MS = 500

/** Plain text of an option for type-ahead: its label when that's text, else its value. */
function optionText(option: SelectOption<string>): string {
  return typeof option.label === 'string' || typeof option.label === 'number'
    ? String(option.label)
    : option.value
}

function isPrintableKey(e: ReactKeyboardEvent): boolean {
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey
}

/**
 * A themed replacement for <select> (its native popup can't be styled). The list opens in a
 * portal like Menu and takes focus while open; keys follow the WAI-ARIA select-only combobox.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  'aria-label': ariaLabel,
  id,
  disabled,
  className = '',
  size = 'md',
  mono = false
}: {
  value: T
  options: SelectOption<T>[]
  onChange: (value: T) => void
  /** Required when there's no visible <label htmlFor={id}>. */
  'aria-label'?: string
  id?: string
  disabled?: boolean
  /** Applied to the trigger button (width etc.). */
  className?: string
  size?: 'sm' | 'md'
  /** Monospace value and options (for names such as database columns). */
  mono?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const listId = useId()
  const optionId = (i: number) => `${listId}-option-${i}`

  const selectedIndex = options.findIndex((o) => o.value === value)
  const disabledFlags = options.map((o) => !!o.disabled)

  const show = (index = selectedIndex) => {
    setActive(index >= 0 && !disabledFlags[index] ? index : edgeIndex(disabledFlags, 'first'))
    setOpen(true)
  }
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) buttonRef.current?.focus()
  }
  const choose = (i: number) => {
    const option = options[i]
    if (!option || option.disabled) return
    close()
    if (option.value !== value) onChange(option.value)
  }
  const typeAhead = (key: string, from: number) => {
    const now = Date.now()
    const recent = now - typed.current.at < TYPE_AHEAD_MS
    typed.current = { text: (recent ? typed.current.text : '') + key, at: now }
    return typeAheadIndex(options.map(optionText), disabledFlags, typed.current.text, from)
  }

  useEffect(() => {
    if (!open) return
    // Hand focus back to the trigger only if the list had it (not after a click elsewhere).
    const listHasFocus = () => !!listRef.current?.contains(document.activeElement)
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!buttonRef.current?.contains(target) && !listRef.current?.contains(target)) {
        close(false)
      }
    }
    // Pinned to where the button was, so it would drift if anything else scrolled.
    const onScroll = (e: Event) => {
      if (!listRef.current?.contains(e.target as Node)) close(listHasFocus())
    }
    const onResize = () => close(listHasFocus())
    document.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
    // close() only touches refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Changes when the options do (callers pass a new array every render, so not that).
  const optionsKey = options.map((o) => `${o.value}${o.disabled ? '\u0001' : ''}`).join('\u0000')

  // Placed on open and again whenever the options change underneath the open list.
  useLayoutEffect(() => {
    const list = listRef.current
    if (!open || !buttonRef.current || !list) {
      setPos(null)
      return
    }
    const anchor = buttonRef.current.getBoundingClientRect()
    // scrollHeight (plus borders): the content's height, not one capped by a previous placement.
    const natural = list.scrollHeight + list.offsetHeight - list.clientHeight
    const { top, left, maxHeight } = placeDropdown(
      anchor,
      {
        width: Math.max(list.offsetWidth, anchor.width),
        height: Math.min(natural, DROPDOWN_MAX_HEIGHT)
      },
      { width: window.innerWidth, height: window.innerHeight }
    )
    setPos({ top, left, maxHeight, minWidth: anchor.width })
  }, [open, optionsKey])

  // Keep the active option valid when the options change while open.
  useEffect(() => {
    if (open) setActive((a) => clampIndex(disabledFlags, a))
    // disabledFlags is captured by optionsKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, optionsKey])

  // Focus once placed: the list can't take focus while it's hidden for measuring.
  const placed = pos !== null
  useEffect(() => {
    if (open && placed) listRef.current?.focus({ preventScroll: true })
  }, [open, placed])

  // Keep the active option in view while moving through a long list.
  useEffect(() => {
    if (open && placed && active >= 0) {
      document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, placed, active])

  const onTriggerKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      show()
    } else if (isPrintableKey(e)) {
      const i = typeAhead(e.key, selectedIndex)
      if (i >= 0) show(i)
    }
  }

  const onListKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const moveTo = (i: number) => {
      e.preventDefault()
      if (i >= 0) setActive(i)
    }
    switch (e.key) {
      case 'ArrowDown':
        return moveTo(moveIndex(disabledFlags, active, 1))
      case 'ArrowUp':
        if (e.altKey) {
          e.preventDefault()
          return choose(active)
        }
        return moveTo(moveIndex(disabledFlags, active, -1))
      case 'PageDown':
        return moveTo(moveIndex(disabledFlags, active, 10))
      case 'PageUp':
        return moveTo(moveIndex(disabledFlags, active, -10))
      case 'Home':
        return moveTo(edgeIndex(disabledFlags, 'first'))
      case 'End':
        return moveTo(edgeIndex(disabledFlags, 'last'))
      case 'Enter':
        e.preventDefault()
        return choose(active)
      case ' ':
        // A space in the middle of typing is part of the search, not a selection.
        if (typed.current.text && Date.now() - typed.current.at < TYPE_AHEAD_MS) {
          return moveTo(typeAhead(' ', active))
        }
        e.preventDefault()
        return choose(active)
      case 'Escape':
        e.preventDefault()
        // Don't also close a dialog the select sits in.
        e.stopPropagation()
        return close()
      case 'Tab':
        // Focus the trigger and let the Tab carry on from there, as with a native select.
        return close()
      default:
        if (isPrintableKey(e)) moveTo(typeAhead(e.key, active))
    }
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        id={id}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={onTriggerKeyDown}
        className={`inline-flex max-w-full items-center justify-between gap-2 rounded-btn border bg-sidebar text-left text-text outline-none transition-colors focus:border-mark disabled:cursor-not-allowed disabled:opacity-50 ${open ? 'border-mark' : 'border-border-strong'} ${SELECT_SIZES[size]} ${className}`}
      >
        <span className={`min-w-0 truncate ${mono ? 'font-mono' : ''}`}>
          {selectedIndex >= 0 ? (
            options[selectedIndex].label
          ) : value ? (
            // A value the options don't list (e.g. one the catalogue doesn't know): show it raw.
            value
          ) : (
            <span className="text-faint">Select…</span>
          )}
        </span>
        <ChevronDownIcon
          className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open &&
        createPortal(
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label={ariaLabel}
            aria-labelledby={ariaLabel ? undefined : id}
            aria-activedescendant={active >= 0 ? optionId(active) : undefined}
            onKeyDown={onListKeyDown}
            style={pos ?? { top: 0, left: 0, visibility: 'hidden' }}
            className={`${POPUP_PANEL} max-h-[300px] overflow-auto outline-none`}
          >
            {options.map((option, i) => {
              const isSelected = i === selectedIndex
              return (
                <div
                  key={option.value}
                  id={optionId(i)}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={option.disabled || undefined}
                  onMouseMove={() => !option.disabled && i !== active && setActive(i)}
                  onClick={() => choose(i)}
                  className={`flex items-center gap-2.5 rounded-sm px-2 py-1.5 text-sm transition-colors ${
                    option.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                  } ${i === active ? 'bg-panel-2' : ''} ${
                    isSelected ? 'font-medium text-text' : 'text-text-2'
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate ${mono ? 'font-mono' : ''}`}>
                      {option.label}
                    </span>
                    {option.hint && (
                      <span className="block truncate text-xs text-faint">{option.hint}</span>
                    )}
                  </span>
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    {isSelected && <CheckIcon className="h-4 w-4 text-link" />}
                  </span>
                </div>
              )
            })}
          </div>,
          document.body
        )}
    </>
  )
}

export function TextLink({
  onClick,
  disabled,
  children
}: {
  onClick: () => void
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="text-[13px] font-medium text-link hover:underline disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline"
    >
      {children}
    </button>
  )
}

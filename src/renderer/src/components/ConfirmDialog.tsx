import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { confirmStopEnabled, type ServerRecord } from '../../../shared/types'
import { Button } from './ui'

/** The panel, focus handling and Escape/outside-click of every modal dialog. */
export function Dialog({
  title,
  width = 400,
  onCancel,
  children
}: {
  title: string
  width?: number
  /** Null while the dialog can't be dismissed. */
  onCancel: (() => void) | null
  children: ReactNode
}) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const onCancelRef = useRef(onCancel)
  onCancelRef.current = onCancel
  // Read during the first render, before Cancel takes focus: the element to return focus to.
  const [returnFocus] = useState(() => document.activeElement)
  const pressedOverlay = useRef(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCancelRef.current?.()
        return
      }
      if (e.key !== 'Tab') return
      // Keep Tab and Shift+Tab cycling between the dialog's controls.
      e.preventDefault()
      const controls = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled)'
        ) ?? []
      )
      if (controls.length === 0) return
      const i = controls.indexOf(document.activeElement as HTMLElement)
      const next = e.shiftKey ? (i <= 0 ? controls.length - 1 : i - 1) : (i + 1) % controls.length
      controls[next]!.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus()
    }
  }, [returnFocus])

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
      onMouseDown={(e) => {
        pressedOverlay.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        // Only a press that starts and ends on the overlay cancels (not a drag out of the card).
        if (pressedOverlay.current && e.target === e.currentTarget) onCancel?.()
        pressedOverlay.current = false
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{ width }}
        className="max-h-full max-w-full overflow-y-auto rounded-card border border-border bg-panel p-5 shadow-xl shadow-black/40"
      >
        <h2 id={titleId} className="text-[15px] font-semibold text-text">
          {title}
        </h2>
        {children}
      </div>
    </div>,
    document.body
  )
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onCancel
}: {
  title: string
  body: ReactNode
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Dialog title={title} onCancel={onCancel}>
      <div className="mt-2 text-sm text-text-2">{body}</div>
      <div className="mt-5 flex justify-end gap-2">
        <Button autoFocus onClick={onCancel}>
          Cancel
        </Button>
        <Button variant={danger ? 'danger-solid' : 'primary'} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  )
}

interface Question {
  title: string
  body?: ReactNode
  confirmLabel: string
  danger?: boolean
  /** An extra choice, on to begin with. */
  option?: string
}

type Answer = { option: boolean } | null

/**
 * Asks before doing something: `ask` resolves with the answer, or null when it is cancelled.
 * Render `dialog` somewhere in the caller.
 */
export function useConfirm(): { ask: (question: Question) => Promise<Answer>; dialog: ReactNode } {
  const [asked, setAsked] = useState<{ question: Question; answer: (a: Answer) => void } | null>(
    null
  )
  const [option, setOption] = useState(true)

  const ask = (question: Question): Promise<Answer> =>
    new Promise((resolve) => {
      setOption(true)
      setAsked({ question, answer: resolve })
    })
  const finish = (answer: Answer) => {
    asked?.answer(answer)
    setAsked(null)
  }

  const dialog = asked && (
    <ConfirmDialog
      title={asked.question.title}
      body={
        <div className="space-y-3">
          {asked.question.body}
          {asked.question.option && (
            <label className="flex items-start gap-2.5">
              <input
                type="checkbox"
                className="mt-[3px] h-3.5 w-3.5 shrink-0 accent-accent"
                checked={option}
                onChange={(e) => setOption(e.target.checked)}
              />
              {asked.question.option}
            </label>
          )}
        </div>
      }
      confirmLabel={asked.question.confirmLabel}
      danger={asked.question.danger}
      onConfirm={() => finish({ option })}
      onCancel={() => finish(null)}
    />
  )
  return { ask, dialog }
}

type StopKind = 'stop' | 'restart'

interface Pending {
  kind: StopKind
  name: string
  count: number
  action: () => void
}

/**
 * Stop/restart guard: asks first when players are online and the server wants confirmation,
 * otherwise runs the action straight away. Render `dialog` somewhere in the caller.
 */
export function useStopConfirm() {
  const [pending, setPending] = useState<Pending | null>(null)

  function confirm(
    server: Pick<ServerRecord, 'name' | 'confirmStop'>,
    onlineCount: number,
    kind: StopKind,
    action: () => void
  ) {
    if (confirmStopEnabled(server) && onlineCount > 0)
      setPending({ kind, name: server.name, count: onlineCount, action })
    else action()
  }

  const cancel = () => setPending(null)

  const dialog = pending && (
    <ConfirmDialog
      title={`${pending.kind === 'stop' ? 'Stop' : 'Restart'} ${pending.name}?`}
      body={`${pending.count} ${pending.count === 1 ? 'player' : 'players'} online will be disconnected.`}
      confirmLabel={pending.kind === 'stop' ? 'Stop server' : 'Restart server'}
      danger={pending.kind === 'stop'}
      onConfirm={() => {
        setPending(null)
        pending.action()
      }}
      onCancel={cancel}
    />
  )

  return { confirm, dialog }
}

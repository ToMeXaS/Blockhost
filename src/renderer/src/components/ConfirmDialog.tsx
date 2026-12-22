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
      // Keep Tab and Shift+Tab cycling between the dialog's buttons.
      e.preventDefault()
      const buttons = Array.from(
        dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []
      )
      if (buttons.length === 0) return
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next = e.shiftKey ? (i <= 0 ? buttons.length - 1 : i - 1) : (i + 1) % buttons.length
      buttons[next].focus()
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

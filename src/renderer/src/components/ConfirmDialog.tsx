import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { confirmStopEnabled, type ServerRecord } from '../../../shared/types'
import { Button } from './ui'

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
  const titleId = useId()
  const onCancelRef = useRef(onCancel)
  onCancelRef.current = onCancel

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onCancelRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-[400px] max-w-full rounded-card bg-panel p-5 shadow-xl shadow-black/40"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="text-[15px] font-semibold text-text">
          {title}
        </h2>
        <p className="mt-2 text-sm text-text-2">{body}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button autoFocus onClick={onCancel}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body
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

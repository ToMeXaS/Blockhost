import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { buildChanges, previewSql, type DbChange } from '../../../../shared/dbChanges'
import { errorMessage } from '../../lib/api'
import { Button, ErrorText, Notice } from '../ui'

/** Confirms a batch of staged changes, showing the SQL that will run. */
export function SaveChangesDialog({
  table,
  changes,
  serverRunning,
  onSave,
  onCancel
}: {
  table: string
  changes: DbChange[]
  serverRunning: boolean
  /** Throws → the error is shown in the dialog and it stays open. */
  onSave: () => Promise<void>
  onCancel: () => void
}) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const savingRef = useRef(false)
  savingRef.current = saving
  // Nothing to cancel once the statements are on their way.
  const cancel = () => {
    if (!savingRef.current) onCancel()
  }
  const cancelRef = useRef(cancel)
  cancelRef.current = cancel
  // Read during the first render, before Cancel takes focus: the element to return focus to.
  const [returnFocus] = useState(() => document.activeElement)
  const pressedOverlay = useRef(false)
  const sql = useMemo(() => previewSql(buildChanges(table, changes)), [table, changes])
  const n = changes.length

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        cancelRef.current()
        return
      }
      if (e.key !== 'Tab') return
      // Keep Tab and Shift+Tab cycling inside the dialog (the SQL preview scrolls by keyboard too).
      const items = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]') ??
          []
      )
      if (items.length === 0) return
      e.preventDefault()
      const i = items.indexOf(document.activeElement as HTMLElement)
      const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i + 1) % items.length
      items[next].focus()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus()
    }
  }, [returnFocus])

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await onSave()
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
      onMouseDown={(e) => {
        pressedOverlay.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        // Only a press that starts and ends on the overlay cancels (not a drag out of the card).
        if (pressedOverlay.current && e.target === e.currentTarget) cancel()
        pressedOverlay.current = false
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-2xl space-y-3 rounded-card bg-panel p-5 shadow-xl shadow-black/40"
      >
        <h2 id={titleId} className="text-[15px] font-semibold break-all text-text">
          Save {n} {n === 1 ? 'change' : 'changes'} to {table}?
        </h2>
        {serverRunning && (
          <Notice tone="warn">
            The server is running — plugins may overwrite these changes. Stop it first to be safe.
          </Notice>
        )}
        <pre
          tabIndex={0}
          aria-label="SQL to run"
          className="max-h-72 overflow-auto rounded-btn bg-sidebar p-3 font-mono text-[12px] break-all whitespace-pre-wrap text-text-2"
        >
          {sql}
        </pre>
        {error && <ErrorText>{error}</ErrorText>}
        <div className="flex justify-end gap-2 pt-2">
          <Button autoFocus disabled={saving} onClick={cancel}>
            Cancel
          </Button>
          <Button variant="primary" disabled={saving} onClick={save}>
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}

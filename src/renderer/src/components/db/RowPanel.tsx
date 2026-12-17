import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import type { DbCell, DbColumnInfo } from '../../../../shared/types'
import { useCopy } from '../../hooks/useCopy'
import { errorMessage } from '../../lib/api'
import { columnsToFetch, editorRows, isUnchangedText, prettyJson } from '../../lib/rowView'
import { CopyButton } from '../CopyRow'
import { CloseIcon, KeyIcon } from '../icons'
import { Badge, Button, ErrorText, inputClass } from '../ui'

/** A cut-off value's full text: still loading, failed, or loaded. */
type Full =
  { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; v: string | null }

/**
 * A field's value swapped for an input in place: Enter or leaving it applies, Escape cancels.
 * Multi-line values get an auto-growing textarea, where Shift+Enter adds a line.
 */
function FieldEditor({
  column,
  start,
  onApply,
  onClose
}: {
  column: DbColumnInfo
  /** The value being edited: null for NULL or an unset draft column. */
  start: string | null
  onApply: (value: string | null) => void
  /** `refocus`: put focus back on the value (Enter, Escape, Set NULL — not when tabbing away). */
  onClose: (refocus: boolean) => void
}) {
  const [text, setText] = useState(start ?? '')
  const multiline = /[\r\n]/.test(start ?? '')
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const closed = useRef(false)

  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])

  const finish = (value: string | null | undefined, refocus: boolean) => {
    if (closed.current) return
    closed.current = true
    if (value === null) onApply(null)
    else if (value !== undefined && !isUnchangedText(value, start)) onApply(value)
    onClose(refocus)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Escape') {
      // Cancels this edit only; the panel stays open.
      e.preventDefault()
      e.stopPropagation()
      finish(undefined, true)
    } else if (e.key === 'Enter' && !(multiline && e.shiftKey)) {
      // Enter that confirms an IME composition belongs to the composition.
      if (e.nativeEvent.isComposing) return
      e.preventDefault()
      finish(text, true)
    }
  }
  const onBlur = (e: FocusEvent) => {
    // Tabbing between the input and "Set NULL" keeps the editor open; leaving it applies.
    if (e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget)) return
    finish(text, false)
  }
  const props = {
    ref,
    className: `${inputClass} py-1 font-mono text-[13px]`,
    value: text,
    'aria-label': `New value for ${column.name}`,
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onKeyDown,
    onBlur
  }

  return (
    <div ref={box} className="space-y-1">
      {multiline ? <textarea {...props} rows={editorRows(text)} /> : <input {...props} />}
      {column.nullable && (
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-1.5 text-xs"
          // Keeps the input from applying its text on blur before NULL is staged.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => finish(null, true)}
          onBlur={onBlur}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.preventDefault()
            e.stopPropagation()
            finish(undefined, true)
          }}
        >
          Set NULL
        </Button>
      )}
    </div>
  )
}

/** One column of the row: its full value, a copy button and, when allowed, click-to-edit. */
function RowField({
  column,
  cell,
  full,
  canLoad,
  changed,
  placeholder,
  editable,
  onApply
}: {
  column: DbColumnInfo
  /** What the grid shows: the staged value when edited. */
  cell: DbCell
  full: Full | undefined
  /** Whether a cut-off value can be fetched (the row has a usable key). */
  canLoad: boolean
  changed: boolean
  placeholder: string | undefined
  editable: boolean
  onApply: (value: string | null) => void
}) {
  const { copied, copy } = useCopy()
  const [editing, setEditing] = useState(false)
  const valueRef = useRef<HTMLDivElement>(null)
  // Set when an edit ends by keyboard (or Set NULL), so focus goes back to the value.
  const refocusValue = useRef(false)
  useEffect(() => {
    if (editing || !refocusValue.current) return
    refocusValue.current = false
    valueRef.current?.focus()
  }, [editing])

  // The full value when it's known; undefined while a cut-off value isn't loaded.
  const value: string | null | undefined = !cell.truncated
    ? cell.v
    : full?.state === 'ok'
      ? full.v
      : undefined
  const known = value !== undefined
  const json = known && value !== null && !column.binary ? prettyJson(value) : null
  const canEdit = editable && known && !column.binary
  // The row can stop being editable while the editor is open (deleted, page loading).
  const showEditor = editing && canEdit

  let body
  if (placeholder !== undefined) {
    body = <span className="font-mono text-[13px] text-faint">{placeholder || '(no default)'}</span>
  } else if (known) {
    body =
      value === null ? (
        <span className="font-mono text-[13px] text-faint italic">NULL</span>
      ) : (
        <pre className="min-h-5 font-mono text-[13px] break-all whitespace-pre-wrap text-text">
          {json ?? value}
        </pre>
      )
  } else {
    body = (
      <div className="space-y-1.5">
        {full?.state === 'loading' ? (
          <p className="text-[13px] text-faint">Loading…</p>
        ) : full?.state === 'error' ? (
          <ErrorText>{full.message}</ErrorText>
        ) : (
          !canLoad && (
            <p className="text-xs text-faint">Shown cut off — this row has no usable key</p>
          )
        )}
        {full?.state !== 'loading' && (
          <pre className="font-mono text-[13px] break-all whitespace-pre-wrap text-text">{`${cell.v}…`}</pre>
        )}
      </div>
    )
  }

  return (
    <div
      className={`space-y-1.5 rounded-btn border border-border-soft px-3 py-2 ${changed ? 'bg-warn-bg' : 'bg-sidebar'}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-mono text-[13px] text-text">{column.name}</span>
          {column.key && (
            <>
              <KeyIcon className="h-3.5 w-3.5 shrink-0 text-warn" />
              <span className="sr-only">(key)</span>
            </>
          )}
          {json && <Badge tone="info">JSON</Badge>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="truncate text-[11px] text-faint">{column.type}</span>
          {known && value !== null && !column.binary && placeholder === undefined && (
            <CopyButton copied={copied} onCopy={() => copy(value)} label={`Copy ${column.name}`} />
          )}
        </div>
      </div>
      {showEditor ? (
        <FieldEditor
          column={column}
          start={placeholder !== undefined ? null : (value ?? null)}
          onApply={onApply}
          onClose={(refocus) => {
            refocusValue.current = refocus
            setEditing(false)
          }}
        />
      ) : canEdit ? (
        <div
          ref={valueRef}
          role="button"
          tabIndex={0}
          title="Click to edit"
          className="-mx-1.5 cursor-text rounded-btn border border-transparent px-1.5 py-0.5 transition-colors outline-none hover:border-border-strong hover:bg-panel focus-visible:border-accent"
          onClick={() => setEditing(true)}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return
            if (e.key === 'Enter' || e.key === 'F2') {
              e.preventDefault()
              setEditing(true)
            }
          }}
        >
          <span className="sr-only">Edit {column.name}: </span>
          {body}
        </div>
      ) : (
        body
      )}
    </div>
  )
}

/**
 * Right-side panel listing every column of one row top to bottom, so wide tables and long
 * values can be read in full. The parent remounts it for another row.
 */
export function RowPanel({
  title,
  columns,
  cells,
  source,
  loadFull,
  changed,
  placeholder,
  canEdit,
  onApply,
  onClose
}: {
  title: string
  columns: DbColumnInfo[]
  /** The row as the grid shows it, staged values in place. */
  cells: DbCell[]
  /** The row as loaded (drafts: none), which decides what has to be fetched in full. */
  source: DbCell[] | null
  /** Loads one column's full value; null when the row has no usable key. */
  loadFull: ((column: string) => Promise<string | null>) | null
  changed: (column: number) => boolean
  placeholder: (column: number) => string | undefined
  canEdit: (column: number) => boolean
  onApply: (column: number, value: string | null) => void
  onClose: () => void
}) {
  // Cut-off columns start as loading, so their preview doesn't flash before "Loading…".
  const [full, setFull] = useState<Record<number, Full>>(() =>
    source && loadFull
      ? Object.fromEntries(columnsToFetch(columns, source).map((j) => [j, { state: 'loading' }]))
      : {}
  )

  useEffect(() => {
    if (!source || !loadFull) return
    let alive = true
    for (const j of columnsToFetch(columns, source)) {
      loadFull(columns[j].name)
        .then((v) => {
          if (alive) setFull((f) => ({ ...f, [j]: { state: 'ok', v } }))
        })
        .catch((err) => {
          if (alive) setFull((f) => ({ ...f, [j]: { state: 'error', message: errorMessage(err) } }))
        })
    }
    return () => {
      alive = false
    }
    // Loaded once per row; the parent remounts the panel for another row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <aside
      aria-label={title}
      className="max-h-[calc(100vh-300px)] w-[380px] shrink-0 space-y-3 overflow-auto rounded-card bg-panel-2 p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close row"
          title="Close row"
          className="inline-flex h-7 w-7 items-center justify-center rounded-btn text-muted transition-colors hover:bg-panel hover:text-text"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="space-y-2">
        {columns.map((c, j) => (
          <RowField
            key={`${j}:${c.name}`}
            column={c}
            cell={cells[j]}
            full={full[j]}
            canLoad={loadFull !== null}
            changed={changed(j)}
            placeholder={placeholder(j)}
            editable={canEdit(j)}
            onApply={(v) => onApply(j, v)}
          />
        ))}
      </div>
    </aside>
  )
}

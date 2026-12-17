import { useEffect, useState } from 'react'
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

/** One column of the row: its full value, a copy button and, when allowed, an editor. */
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
  // The editor's starting text while it's open, else null.
  const [initial, setInitial] = useState<string | null>(null)
  const [text, setText] = useState('')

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
  const editing = initial !== null && canEdit

  const startEdit = () => {
    const seed = value ?? ''
    setInitial(seed)
    setText(seed)
  }
  const close = () => setInitial(null)
  const apply = () => {
    if (editing && !isUnchangedText(text, initial)) onApply(text)
    close()
  }

  let body
  if (placeholder !== undefined) {
    body = <span className="font-mono text-[13px] text-faint">{placeholder || '(no default)'}</span>
  } else if (known) {
    body =
      value === null ? (
        <span className="font-mono text-[13px] text-faint italic">NULL</span>
      ) : (
        <pre className="font-mono text-[13px] break-all whitespace-pre-wrap text-text">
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
          {canEdit && !editing && (
            <Button size="sm" variant="ghost" className="h-7 px-2" onClick={startEdit}>
              Edit
            </Button>
          )}
        </div>
      </div>
      {!editing ? (
        body
      ) : (
        <div className="space-y-2">
          <textarea
            autoFocus
            className={`${inputClass} font-mono text-[13px]`}
            rows={editorRows(initial ?? '')}
            value={text}
            aria-label={`New value for ${column.name}`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              // Escape cancels this edit; the next one closes the panel.
              e.preventDefault()
              e.stopPropagation()
              close()
            }}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={close}>
              Cancel
            </Button>
            {column.nullable && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onApply(null)
                  close()
                }}
              >
                Set NULL
              </Button>
            )}
            <Button size="sm" variant="primary" onClick={apply}>
              Apply
            </Button>
          </div>
        </div>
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
  const [full, setFull] = useState<Record<number, Full>>({})

  useEffect(() => {
    if (!source || !loadFull) return
    const wanted = columnsToFetch(columns, source)
    if (wanted.length === 0) return
    let alive = true
    setFull(Object.fromEntries(wanted.map((j) => [j, { state: 'loading' } as Full])))
    for (const j of wanted) {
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

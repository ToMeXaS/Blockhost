import { useEffect, useState } from 'react'
import type { DbCell, DbColumnInfo } from '../../../../shared/types'
import { useCopy } from '../../hooks/useCopy'
import { errorMessage } from '../../lib/api'
import { CopyButton } from '../CopyRow'
import { CloseIcon } from '../icons'
import { Badge, Button, ErrorText, inputClass } from '../ui'

/** The value pretty-printed when it is a JSON object or array, else null. */
function prettyJson(value: string): string | null {
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed !== null && typeof parsed === 'object' ? JSON.stringify(parsed, null, 2) : null
  } catch {
    return null
  }
}

/** Right-side panel with a cell's full value, and an editor when the cell can be changed. */
export function CellPanel({
  column,
  cell,
  loadFull,
  editable,
  onApply,
  onClose
}: {
  column: DbColumnInfo
  cell: DbCell
  /** Loads the full value when the cell is truncated; null when it can't be loaded (no key). */
  loadFull: (() => Promise<string | null>) | null
  editable: boolean
  onApply?: (value: string | null) => void
  onClose: () => void
}) {
  const needsLoad = Boolean(cell.truncated && loadFull)
  // undefined while the full value isn't known (loading, failed, or it can't be loaded).
  const [full, setFull] = useState<string | null | undefined>(cell.truncated ? undefined : cell.v)
  const [loading, setLoading] = useState(needsLoad)
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState(cell.truncated ? '' : (cell.v ?? ''))
  const { copied, copy } = useCopy()

  useEffect(() => {
    if (!cell.truncated || !loadFull) return
    let alive = true
    loadFull()
      .then((v) => {
        if (!alive) return
        setFull(v)
        setText(v ?? '')
        setLoading(false)
      })
      .catch((err) => {
        if (!alive) return
        setError(errorMessage(err))
        setLoading(false)
      })
    return () => {
      alive = false
    }
    // Loaded once per cell; the parent remounts the panel for another cell.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const loaded = full !== undefined
  // What's on screen: the full value once known, else the cut-off preview.
  const shown = loaded ? full : cell.v
  const json = shown === null ? null : prettyJson(shown)
  const canEdit = editable && !!onApply && loaded && !column.binary
  // The textarea turns CRLF (and lone CR) into LF. Unless the user changed the text, apply the
  // value as loaded, so opening a cell and clicking Apply never rewrites its line breaks.
  const original = full ?? ''
  const applyText = () => onApply?.(text === original.replace(/\r\n?/g, '\n') ? original : text)

  return (
    <aside className="w-[360px] shrink-0 space-y-3 rounded-card bg-panel-2 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-mono text-sm text-text">{column.name}</div>
          <div className="truncate text-[11px] text-faint">{column.type}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {json && <Badge tone="info">JSON</Badge>}
          {shown !== null && !loading && (
            <CopyButton
              copied={copied}
              onCopy={() => copy(shown)}
              label={loaded ? 'Copy value' : 'Copy shown value'}
            />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-7 w-7 items-center justify-center rounded-btn text-muted transition-colors hover:bg-panel hover:text-text"
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-faint">Loading full value…</p>
      ) : (
        <>
          {error && <ErrorText>{error}</ErrorText>}
          {cell.truncated && !loadFull && (
            <p className="text-xs text-faint">
              Only the start of this value is shown. Rows without a key can&apos;t load the rest.
            </p>
          )}
          <div className="max-h-[50vh] overflow-auto rounded-btn border border-border-soft bg-sidebar px-3 py-2">
            {shown === null ? (
              <span className="font-mono text-[13px] text-faint italic">NULL</span>
            ) : (
              <pre className="font-mono text-[13px] break-all whitespace-pre-wrap text-text-2">
                {json ?? (loaded ? shown : `${shown}…`)}
              </pre>
            )}
          </div>
        </>
      )}

      {canEdit && (
        <div className="space-y-2">
          <textarea
            className={`${inputClass} font-mono`}
            rows={8}
            value={text}
            aria-label={`New value for ${column.name}`}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => onApply(null)}>
              Set NULL
            </Button>
            <Button size="sm" variant="primary" onClick={applyText}>
              Apply
            </Button>
          </div>
        </div>
      )}
    </aside>
  )
}

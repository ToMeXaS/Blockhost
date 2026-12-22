import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { ServerPatch, ServerView } from '../../../../../shared/types'
import { useToast } from '../../../components/Toaster'
import { inputClass } from '../../../components/ui'
import { api, errorMessage } from '../../../lib/api'

/** Commits a field on Enter by blurring it, so onBlur is the one place that saves. */
export const blurOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur()
}

export function SettingRow({
  title,
  helper,
  children
}: {
  title: string
  helper: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex min-h-[64px] items-center justify-between gap-6 border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-text">{title}</p>
        <p className="mt-0.5 text-[13px] text-muted">{helper}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">{children}</div>
    </div>
  )
}

/** A field that saves when it is left or Enter is pressed; Escape and failed saves undo it. */
export function CommitInput({
  value,
  label,
  width,
  numeric = false,
  disabled = false,
  onCommit
}: {
  /** The saved value, or null while it is unknown. */
  value: string | null
  label: string
  /** Width class for the field, e.g. `w-24`. */
  width: string
  numeric?: boolean
  disabled?: boolean
  /** Saves the trimmed text; false puts the saved value back. */
  onCommit: (text: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState(value ?? '')
  const [saving, setSaving] = useState(false)
  useEffect(() => setDraft(value ?? ''), [value])

  async function commit() {
    const text = draft.trim()
    if (value === null || text === value) {
      setDraft(value ?? '')
      return
    }
    setSaving(true)
    if (!(await onCommit(text))) setDraft(value)
    setSaving(false)
  }

  return (
    <div className={width}>
      <input
        aria-label={label}
        inputMode={numeric ? 'numeric' : undefined}
        className={`${inputClass} ${numeric ? 'font-mono' : ''}`}
        disabled={disabled || saving || value === null}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          blurOnEnter(e)
          if (e.key === 'Escape') setDraft(value ?? '')
        }}
      />
    </div>
  )
}

/** Saves a switch right away; `revert` undoes the optimistic local state on error. */
export function useSavePatch(server: ServerView, onChanged: () => void) {
  const toast = useToast()
  /** Rows with a save in flight; each row only blocks itself. */
  const [saving, setSaving] = useState<ReadonlySet<keyof ServerPatch>>(new Set())

  async function save(key: keyof ServerPatch, patch: ServerPatch, revert: () => void) {
    setSaving((keys) => new Set(keys).add(key))
    try {
      await api.updateServer(server.id, patch)
      onChanged()
    } catch (err) {
      revert()
      toast.error(errorMessage(err))
    } finally {
      setSaving((keys) => {
        const next = new Set(keys)
        next.delete(key)
        return next
      })
    }
  }

  return { saving, save }
}

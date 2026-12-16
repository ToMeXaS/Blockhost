import type { ReactNode } from 'react'
import { CheckIcon, CopyIcon } from './icons'

export type CopyProps = { copied: boolean; onCopy: () => void }

export function CopyButton({
  copied,
  onCopy,
  label = 'Copy address'
}: CopyProps & { label?: string }) {
  return (
    <button
      type="button"
      onClick={onCopy}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : 'Copy'}
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-btn transition-colors hover:bg-panel-2 ${copied ? 'text-accent' : 'text-muted hover:text-text'}`}
    >
      {copied ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
    </button>
  )
}

/**
 * Compact monospace value with a copy button. `display` replaces the shown text (for masked
 * values); `extra` sits before the copy button; without `onCopy` there is no copy button.
 */
export function CopyRow({
  value,
  display,
  extra,
  copied = false,
  onCopy,
  copyLabel
}: Partial<CopyProps> & {
  value: string
  display?: ReactNode
  extra?: ReactNode
  copyLabel?: string
}) {
  return (
    <div className="flex min-h-9 items-center gap-2 rounded-btn border border-border-soft bg-sidebar py-1 pr-1 pl-3">
      <code
        className="min-w-0 flex-1 truncate font-mono text-sm text-text"
        title={display === undefined ? value : undefined}
      >
        {display ?? value}
      </code>
      {extra}
      {onCopy && <CopyButton copied={copied} onCopy={onCopy} label={copyLabel} />}
    </div>
  )
}

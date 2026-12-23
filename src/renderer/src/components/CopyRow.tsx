import type { ReactNode } from 'react'
import { useCopy } from '../hooks/useCopy'
import { CheckIcon, CopyIcon } from './icons'
import { Button } from './ui'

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
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-btn transition-colors hover:bg-panel-2 ${copied ? 'text-link' : 'text-muted hover:text-text'}`}
    >
      {copied ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
    </button>
  )
}

/** A button that says Copy, then Copied, without changing its width. */
export function CopyTextButton({
  value,
  label,
  size = 'sm',
  variant = 'secondary',
  className = ''
}: {
  value: string
  label: string
  size?: 'sm' | 'md'
  variant?: 'primary' | 'secondary'
  className?: string
}) {
  const { copied, copy } = useCopy()
  return (
    <Button
      size={size}
      variant={variant}
      aria-label={copied ? 'Copied' : label}
      onClick={() => copy(value)}
      className={className}
    >
      <span className="grid">
        <span className={`col-start-1 row-start-1 ${copied ? 'invisible' : ''}`}>Copy</span>
        <span className={`col-start-1 row-start-1 ${copied ? '' : 'invisible'}`}>Copied</span>
      </span>
    </Button>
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
    <div className="flex min-h-9 items-center gap-2 rounded-btn bg-inset py-1 pr-1 pl-3">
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

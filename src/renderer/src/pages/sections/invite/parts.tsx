import type { ReactNode } from 'react'
import { CopyTextButton } from '../../../components/CopyRow'

/** One of the two ways to let friends in over the internet. */
export function Way({
  title,
  badge,
  description,
  children,
  footer
}: {
  title: string
  badge?: ReactNode
  description: string
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-2 rounded-[7px] bg-inset px-4 py-3.5"
    >
      <div className="flex min-h-5 items-center justify-between gap-3">
        <h3 className="font-semibold">{title}</h3>
        {badge}
      </div>
      <p className="mb-1 text-[13px] text-muted">{description}</p>
      <div className="mt-auto space-y-2.5">{children}</div>
      {footer && <div className="flex flex-wrap gap-x-4 gap-y-1">{footer}</div>}
    </section>
  )
}

/** An address to give to someone, with the button that copies it. */
export function Address({
  value,
  primary = false,
  dim = false
}: {
  value: string
  /** The one friends are meant to use right now. */
  primary?: boolean
  dim?: boolean
}) {
  return (
    <div className="flex gap-2">
      <code
        title={value}
        className={`flex h-[38px] min-w-0 flex-1 items-center rounded-btn border border-border-strong bg-inset px-3 font-mono text-[15px] ${dim ? 'text-muted' : ''}`}
      >
        <span className="truncate">{value}</span>
      </code>
      <CopyTextButton
        value={value}
        label={`Copy ${value}`}
        size="md"
        variant={primary ? 'primary' : 'secondary'}
        className="!h-[38px]"
      />
    </div>
  )
}

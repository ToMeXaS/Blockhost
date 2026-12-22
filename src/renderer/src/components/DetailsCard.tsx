import type { ReactNode } from 'react'
import { SERVER_TYPE_LABELS, type ServerView } from '../../../shared/types'
import { formatRam, javaLabel, serverAddress } from '../lib/format'
import { Card, TextLink } from './ui'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 truncate text-text">{children}</dd>
    </div>
  )
}

/** What the server is set up as; everything here is changed in Settings. */
export function DetailsCard({ server, onEdit }: { server: ServerView; onEdit: () => void }) {
  const address = serverAddress(server)
  return (
    <Card title="Details" actions={<TextLink onClick={onEdit}>Edit</TextLink>}>
      <dl className="divide-y divide-border-soft text-sm">
        <Row label="Name">
          <span title={server.name}>{server.name}</span>
        </Row>
        <Row label="Version">
          {SERVER_TYPE_LABELS[server.type]} {server.mcVersion}
        </Row>
        <Row label="Memory">{formatRam(server.ramMb)}</Row>
        <Row label="Java">{javaLabel(server.javaPath)}</Row>
        <Row label="Address">
          <span title={address} className="font-mono text-[13px]">
            {address}
          </span>
        </Row>
      </dl>
    </Card>
  )
}

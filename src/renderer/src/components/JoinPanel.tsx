import { useEffect, useState, type ReactNode } from 'react'
import type { ServerView } from '../../../shared/types'
import { useUpnpStatus } from '../hooks/useUpnpStatus'
import { api } from '../lib/api'
import { internetAccess } from '../lib/joinInfo'
import { orderLanIps } from '../lib/lanAddresses'
import { CopyTextButton } from './CopyRow'
import { Button, Card } from './ui'

function Row({
  label,
  address,
  children,
  action
}: {
  label: string
  address?: string
  /** Shown while there is no address. */
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-border-soft py-2 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-xs text-muted">{label}</p>
        {address ? (
          <p title={address} className="truncate font-mono text-[13px] text-text">
            {address}
          </p>
        ) : (
          <p className="text-[13px] text-text">{children}</p>
        )}
      </div>
      {address ? <CopyTextButton value={address} label={`Copy ${address}`} /> : action}
    </div>
  )
}

const WAITING = {
  waiting: 'Opens when the server runs',
  opening: 'Opening your router…',
  problem: "Your router didn't allow it",
  off: 'Not set up yet'
} as const

/** The addresses players type, for each place they can join from. */
export function JoinPanel({ server, onInvite }: { server: ServerView; onInvite: () => void }) {
  const [lan, setLan] = useState<string | null>(null)
  const [upnp] = useUpnpStatus(server.id, `${server.upnp === true}:${server.status}`)
  const internet = internetAccess(server, upnp)

  useEffect(() => {
    let alive = true
    api
      .lanIps()
      .then((ips) => {
        if (alive) setLan(orderLanIps(ips)[0] ?? null)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  return (
    <Card title="Join this server">
      <div className="-mt-1">
        <Row label="On this PC" address={`localhost:${server.port}`} />
        {lan && <Row label="On your Wi-Fi" address={`${lan}:${server.port}`} />}
        {internet.state === 'ready' ? (
          <Row label="Over the internet" address={internet.address} />
        ) : (
          <Row
            label="Over the internet"
            action={
              <Button
                size="sm"
                variant={internet.state === 'off' ? 'primary' : 'secondary'}
                onClick={onInvite}
              >
                {internet.state === 'off' ? 'Set up' : 'Open'}
              </Button>
            }
          >
            {WAITING[internet.state]}
          </Row>
        )}
      </div>
    </Card>
  )
}

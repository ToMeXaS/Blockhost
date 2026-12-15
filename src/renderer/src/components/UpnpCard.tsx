import { useEffect, useState, type ReactNode } from 'react'
import type { ServerView, UpnpStatus } from '../../../shared/types'
import { api, errorMessage } from '../lib/api'
import { Badge, Button, Card, Notice, Switch } from './ui'
import { useToast } from './Toaster'

export function UpnpCard({
  server,
  status,
  setStatus,
  onChanged,
  heroAddress,
  onUsePlayit
}: {
  server: ServerView
  status: UpnpStatus | null
  setStatus: (status: UpnpStatus) => void
  onChanged: () => void
  heroAddress: (address: string) => ReactNode
  onUsePlayit: () => void
}) {
  const toast = useToast()
  const [enabled, setEnabled] = useState(server.upnp ?? false)
  const [busy, setBusy] = useState(false)

  useEffect(() => setEnabled(server.upnp ?? false), [server.upnp])

  async function toggle(on: boolean) {
    setEnabled(on)
    setBusy(true)
    try {
      setStatus(await api.upnpSetEnabled(server.id, on))
      onChanged()
    } catch (err) {
      setEnabled(!on)
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function retry() {
    setBusy(true)
    try {
      setStatus(await api.upnpRetry(server.id))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  let body: ReactNode = null
  if (enabled && status) {
    if (status.state === 'waiting') {
      body = (
        <p className="text-sm text-muted">
          {status.message ?? 'Start the server to open the port.'}
        </p>
      )
    } else if (status.state === 'opening' || (status.state === 'open' && !status.address)) {
      body = <p className="text-sm text-muted">Opening port {server.port} on your router…</p>
    } else if (status.state === 'open' && status.address) {
      body = (
        <div className="space-y-1.5">
          {heroAddress(status.address)}
          <p className="text-xs text-faint">
            If friends can&apos;t connect, allow Java through Windows Firewall (see Port forwarding
            below).
          </p>
        </div>
      )
    } else if (
      status.state === 'no-router' ||
      status.state === 'cgnat' ||
      status.state === 'error'
    ) {
      body = (
        <Notice tone="warn">
          <div className="space-y-2">
            <p>{status.message}</p>
            <div className="flex flex-wrap gap-2">
              {status.state !== 'cgnat' && (
                <Button size="sm" disabled={busy} onClick={() => void retry()}>
                  Try again
                </Button>
              )}
              <Button size="sm" onClick={onUsePlayit}>
                Use playit.gg instead
              </Button>
            </div>
          </div>
        </Notice>
      )
    }
  }

  return (
    <Card
      title="Invite friends over the internet"
      description="Opens the server's port on your router so friends can join on your own internet address. No account needed."
      actions={enabled && status?.state === 'open' ? <Badge tone="accent">Open</Badge> : undefined}
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <label htmlFor="upnp-switch" className="cursor-pointer text-sm text-text">
              Open on your router (UPnP)
            </label>
            <p className="text-xs text-faint">
              Only while the server is running. Closes again when it stops.
            </p>
          </div>
          <Switch
            id="upnp-switch"
            checked={enabled}
            onChange={(on) => void toggle(on)}
            disabled={busy}
            label="Open on your router (UPnP)"
          />
        </div>
        {body}
      </div>
    </Card>
  )
}

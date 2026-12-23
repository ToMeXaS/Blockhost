import { useEffect, useState, type ReactNode } from 'react'
import type { ServerView, UpnpStatus } from '../../../../../shared/types'
import { useToast } from '../../../components/Toaster'
import { Badge, Button, TextLink } from '../../../components/ui'
import { api, errorMessage } from '../../../lib/api'
import { Address, Way } from './parts'

/** Opens the server's port on the router (UPnP), so friends join on this PC's own address. */
export function RouterWay({
  server,
  status,
  setStatus,
  onChanged,
  onHelp
}: {
  server: ServerView
  status: UpnpStatus | null
  setStatus: (status: UpnpStatus) => void
  onChanged: () => void
  /** Shows what to check when friends still can't connect. */
  onHelp: () => void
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

  const state = enabled ? (status?.state ?? 'opening') : 'off'
  const address = state === 'open' ? status?.address : undefined
  const failed = state === 'no-router' || state === 'cgnat' || state === 'error'

  let body: ReactNode
  if (!enabled)
    body = (
      <Button variant="primary" disabled={busy} onClick={() => void toggle(true)}>
        Open it for me
      </Button>
    )
  else if (address) body = <Address value={address} primary />
  else if (failed)
    body = (
      <>
        <p className="text-[13px] text-warn">{status?.message}</p>
        {state === 'cgnat' ? (
          <p className="text-[13px] text-muted">Use the playit.gg tunnel instead.</p>
        ) : (
          <Button disabled={busy} onClick={() => void retry()}>
            Try again
          </Button>
        )}
      </>
    )
  else if (state === 'waiting')
    body = (
      <p className="text-[13px]">{status?.message ?? 'Start the server and the port opens.'}</p>
    )
  else body = <p className="text-[13px]">Opening port {server.port} on your router…</p>

  return (
    <Way
      title="Open your router"
      badge={
        address ? (
          <Badge tone="accent">Open</Badge>
        ) : enabled ? undefined : (
          <Badge>Try this first</Badge>
        )
      }
      description="No account and no extra delay. Works if your router allows UPnP. Only open while the server runs."
      footer={
        enabled && (
          <>
            <TextLink disabled={busy} onClick={() => void toggle(false)}>
              {address ? 'Close it again' : 'Turn this off'}
            </TextLink>
            {address && <TextLink onClick={onHelp}>Friends can’t connect?</TextLink>}
          </>
        )
      }
    >
      {body}
    </Way>
  )
}

import { useEffect, useState, type ReactNode } from 'react'
import type { ServerView, TunnelState, TunnelStatus } from '../../../../../shared/types'
import { useConfirm } from '../../../components/ConfirmDialog'
import { useToast } from '../../../components/Toaster'
import { Badge, Button, ErrorText, TextLink } from '../../../components/ui'
import { api, ApiCallError, errorMessage } from '../../../lib/api'
import { Address, Way } from './parts'

const BADGES: Partial<
  Record<TunnelState, { tone: 'accent' | 'warn' | 'danger' | 'neutral'; label: string }>
> = {
  downloading: { tone: 'warn', label: 'Downloading' },
  connecting: { tone: 'warn', label: 'Connecting' },
  online: { tone: 'accent', label: 'Online' },
  'needs-setup': { tone: 'warn', label: 'One more step' },
  error: { tone: 'danger', label: 'Not working' }
}

/** Lets friends in through a playit.gg tunnel, which needs nothing from the router. */
export function PlayitWay({
  server,
  recommended,
  onChanged
}: {
  server: ServerView
  /** The router said no, so this is the way that is left. */
  recommended: boolean
  onChanged: () => void
}) {
  const toast = useToast()
  const { ask, dialog } = useConfirm()
  const [linked, setLinked] = useState<boolean | null>(null)
  const [linking, setLinking] = useState(false)
  const [status, setStatus] = useState<TunnelStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const shared = server.tunnel?.enabled ?? false

  const refreshAccount = () => {
    api
      .tunnelAccount()
      .then((a) => setLinked(a.linked))
      .catch((err) => setError(errorMessage(err)))
  }

  useEffect(refreshAccount, [])
  useEffect(() => {
    api
      .tunnelStatus(server.id)
      .then(setStatus)
      .catch((err) => setError(errorMessage(err)))
  }, [server.id, server.status, shared])
  useEffect(
    () =>
      api.on('tunnel:status', (s) => {
        if (s.serverId !== server.id) return
        setStatus(s)
        if (s.state === 'error') refreshAccount()
      }),
    [server.id]
  )

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (err) {
      if (!(err instanceof ApiCallError && err.code === 'CANCELLED')) toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function link() {
    setLinking(true)
    await run(async () => {
      await api.tunnelLink()
      setLinked(true)
    })
    setLinking(false)
  }

  async function unlink() {
    const answer = await ask({
      title: 'Unlink your playit.gg account?',
      body: 'Friends can’t join through playit.gg any more, on any of your servers. The tunnels stay on your playit.gg account.',
      confirmLabel: 'Unlink account',
      danger: true
    })
    if (!answer) return
    await run(async () => {
      await api.tunnelUnlink()
      setLinked(false)
      onChanged()
    })
  }

  const share = (enabled: boolean) =>
    run(async () => {
      setStatus(await api.tunnelSetShared(server.id, enabled))
      onChanged()
    })

  const variant = recommended ? 'primary' : 'secondary'
  let body: ReactNode
  if (linked === null) body = !error && <p className="text-[13px] text-muted">Loading…</p>
  else if (linking)
    body = (
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px]">Say yes in your browser to finish.</p>
        <Button size="sm" onClick={() => void api.tunnelCancelLink().catch(() => {})}>
          Cancel
        </Button>
      </div>
    )
  else if (!linked)
    body = (
      <>
        {status?.state === 'error' && status.message && <ErrorText>{status.message}</ErrorText>}
        <Button variant={variant} disabled={busy} onClick={() => void link()}>
          Link playit.gg account
        </Button>
      </>
    )
  else if (!shared)
    body = (
      <Button variant={variant} disabled={busy} onClick={() => void share(true)}>
        Get an address
      </Button>
    )
  else if (!status) body = <p className="text-[13px] text-muted">Loading…</p>
  else if (status.state === 'off')
    body = status.address ? (
      <>
        <Address value={status.address} dim />
        <p className="text-[13px] text-muted">Works while the server is running.</p>
      </>
    ) : (
      <p className="text-[13px]">Start the server to get the address.</p>
    )
  else if (status.state === 'downloading')
    body = (
      <>
        <p className="text-[13px]">
          Getting playit ready{status.percent === undefined ? '…' : `, ${status.percent}%`}
        </p>
        {status.percent !== undefined && (
          <div className="h-1.5 overflow-hidden rounded-[2px] bg-border">
            <div className="h-full bg-mark" style={{ width: `${status.percent}%` }} />
          </div>
        )}
      </>
    )
  else if (status.state === 'connecting')
    body = <p className="text-[13px]">Connecting to playit.gg…</p>
  else if (status.state === 'online' && status.address)
    body = <Address value={status.address} primary />
  else if (status.state === 'needs-setup')
    body = (
      <>
        <p className="text-[13px]">
          On playit.gg, add a Minecraft Java tunnel to{' '}
          <code className="font-mono">{status.localAddress}</code>. Blockhost finds it by itself.
        </p>
        <Button
          variant="primary"
          onClick={() => void api.openExternal('https://playit.gg/account/tunnels')}
        >
          Open playit.gg
        </Button>
      </>
    )
  else if (status.state === 'error')
    body = (
      <>
        <ErrorText>{status.message ?? 'playit.gg isn’t working right now.'}</ErrorText>
        <Button
          disabled={busy}
          onClick={() => void run(async () => setStatus(await api.tunnelRetry(server.id)))}
        >
          Try again
        </Button>
      </>
    )

  const badge = linked && shared && status ? BADGES[status.state] : undefined
  return (
    <Way
      title="Use a playit.gg tunnel"
      badge={badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
      description="Works on any connection, even when the router says no. Needs a free playit.gg account."
      footer={
        linked && (
          <>
            {shared && (
              <TextLink disabled={busy} onClick={() => void share(false)}>
                Turn this off
              </TextLink>
            )}
            <TextLink disabled={busy} onClick={() => void unlink()}>
              Unlink playit.gg account
            </TextLink>
          </>
        )
      }
    >
      {error && <ErrorText>{error}</ErrorText>}
      {body}
      {dialog}
    </Way>
  )
}

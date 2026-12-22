import { useState, type ReactNode } from 'react'
import { SERVER_TYPE_LABELS, type ServerView } from '../../../shared/types'
import type { useAutoRestart } from '../hooks/useAutoRestart'
import { useCopy } from '../hooks/useCopy'
import { api, errorMessage } from '../lib/api'
import { nextRestart, restartLabel, serverAddress, upLabel } from '../lib/format'
import { CheckIcon, CopyIcon, FolderIcon, MoreIcon, PowerIcon, RestartIcon } from './icons'
import { ServerIcon } from './ServerIcon'
import { useToast } from './Toaster'
import { Badge, Button, Menu, StatusPill } from './ui'

const iconButtonClass =
  'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-btn border border-border-strong bg-panel-2 text-text-2 transition-colors hover:bg-nav-active hover:text-text'

function CopyAddress({ address }: { address: string }) {
  const { copied, copy } = useCopy()
  return (
    <button
      type="button"
      title={copied ? 'Copied' : `Copy ${address}`}
      aria-label={copied ? 'Address copied' : `Copy address ${address}`}
      onClick={() => copy(address)}
      className="inline-flex h-9 min-w-9 items-center justify-center gap-2 rounded-btn px-2.5 text-text-2 transition-colors hover:bg-panel-2 hover:text-text"
    >
      <span className="hidden max-w-[170px] truncate font-mono text-[13px] min-[1000px]:inline">
        {address}
      </span>
      {copied ? (
        <CheckIcon className="h-4 w-4 shrink-0 text-ok-text" />
      ) : (
        <CopyIcon className="h-4 w-4 shrink-0" />
      )}
    </button>
  )
}

/** The slim bar above every server page: what this server is, how it's doing, and its controls. */
export function ServerHeader({
  server,
  now,
  busy,
  canForceKill,
  autoRestart,
  onStart,
  onStop,
  onRestart,
  onForceKill,
  onOpenSettings
}: {
  server: ServerView
  /** The current time, ticking while the server runs. */
  now: number
  busy: boolean
  canForceKill: boolean
  autoRestart: ReturnType<typeof useAutoRestart>
  onStart: () => void
  onStop: () => void
  onRestart: () => void
  onForceKill: () => void
  onOpenSettings: () => void
}) {
  const toast = useToast()
  const [openingFolder, setOpeningFolder] = useState(false)
  const ready = server.installState === 'ready'
  const running = server.status === 'running'
  const up = running || server.status === 'starting'
  const restartPending = server.status === 'crashed' && autoRestart.restartAt !== null
  const restartTime = running ? server.dailyRestart?.time : undefined

  async function openFolder() {
    setOpeningFolder(true)
    try {
      await api.openFolder(server.id)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setOpeningFolder(false)
    }
  }

  const facts: { key: string; node: ReactNode }[] = [
    { key: 'type', node: `${SERVER_TYPE_LABELS[server.type]} ${server.mcVersion}` }
  ]
  if (running && server.runningSince !== undefined)
    facts.push({ key: 'up', node: upLabel(now - server.runningSince) })
  if (restartTime !== undefined)
    facts.push({
      key: 'restart',
      node: (
        <button
          type="button"
          title="Change in Settings"
          onClick={onOpenSettings}
          className="transition-colors hover:text-text"
        >
          {restartLabel(nextRestart(restartTime, new Date(now)), new Date(now))}
        </button>
      )
    })

  return (
    <header className="flex items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <ServerIcon serverId={server.id} size={40} />
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 title={server.name} className="truncate text-xl font-bold leading-7 tracking-tight">
              {server.name}
            </h1>
            {ready ? (
              <StatusPill status={server.status} />
            ) : (
              <Badge tone={server.installState === 'failed' ? 'danger' : 'warn'}>
                {server.installState === 'failed' ? 'Install failed' : 'Installing…'}
              </Badge>
            )}
            {ready && restartPending && (
              <Badge tone="warn">Restarting in {autoRestart.secondsLeft}s…</Badge>
            )}
          </div>
          <p className="flex items-center gap-1.5 truncate text-[13px] text-muted">
            {facts.map((fact, i) => (
              <span key={fact.key} className="flex items-center gap-1.5 whitespace-nowrap">
                {i > 0 && <span aria-hidden="true">·</span>}
                {fact.node}
              </span>
            ))}
          </p>
        </div>
      </div>

      {ready && (
        <div className="flex shrink-0 items-center gap-2">
          <CopyAddress address={serverAddress(server)} />
          <button
            type="button"
            title="Open server folder"
            aria-label="Open server folder"
            disabled={openingFolder}
            onClick={() => void openFolder()}
            className={iconButtonClass}
          >
            <FolderIcon className="h-4 w-4" />
          </button>
          {restartPending && (
            <Button
              onClick={() =>
                void autoRestart.cancel().catch((err) => toast.error(errorMessage(err)))
              }
            >
              Cancel restart
            </Button>
          )}
          {up && (
            <button
              type="button"
              title="Restart server"
              aria-label="Restart server"
              disabled={busy || !running}
              onClick={onRestart}
              className={`${iconButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <RestartIcon className="h-4 w-4" />
            </button>
          )}
          {up ? (
            <Button variant="danger" disabled={busy} onClick={onStop}>
              <PowerIcon className="h-4 w-4" />
              Stop
            </Button>
          ) : server.status === 'stopping' ? (
            <Button variant="danger" disabled>
              Stopping…
            </Button>
          ) : (
            <Button variant="primary" disabled={busy} onClick={onStart}>
              <PowerIcon className="h-4 w-4" />
              Start
            </Button>
          )}
          <Menu
            label="More actions"
            align="right"
            buttonClassName={iconButtonClass}
            button={<MoreIcon className="h-4 w-4" />}
            items={[
              {
                label: 'Force kill',
                hint: 'Available after 30 s of stopping',
                danger: true,
                disabled: !canForceKill,
                onSelect: onForceKill
              }
            ]}
          />
        </div>
      )}
    </header>
  )
}

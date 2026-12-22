import { useState, type ReactNode } from 'react'
import { SERVER_TYPE_LABELS, type ServerView } from '../../../shared/types'
import type { useAutoRestart } from '../hooks/useAutoRestart'
import { useCopy } from '../hooks/useCopy'
import { useServerIcon } from '../hooks/useServerIcon'
import { api, errorMessage } from '../lib/api'
import {
  nextRestart,
  restartLabel,
  serverAddress,
  serverDot,
  serverStatusText,
  upLabel
} from '../lib/format'
import { CheckIcon, FolderIcon, MoreIcon } from './icons'
import { useToast } from './Toaster'
import { Button, iconButtonClass, Menu, StatusMark, StatusText } from './ui'

/** The address players use; the button is the address itself. */
function CopyAddress({ address }: { address: string }) {
  const { copied, copy } = useCopy()
  return (
    <Button
      title={copied ? 'Copied' : `Copy ${address}`}
      aria-label={copied ? 'Address copied' : `Copy address ${address}`}
      onClick={() => copy(address)}
    >
      <span className="grid">
        {/* Both stay in the grid cell, so the button keeps its width while it says "Copied". */}
        <span
          className={`col-start-1 row-start-1 max-w-[190px] truncate ${copied ? 'invisible' : ''}`}
        >
          {address}
        </span>
        {copied && (
          <span className="col-start-1 row-start-1 flex items-center justify-center gap-1.5 text-ok-text">
            <CheckIcon className="h-4 w-4" />
            Copied
          </span>
        )}
      </span>
    </Button>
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
  const icon = useServerIcon(server.id)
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
  if (ready && restartPending)
    facts.push({
      key: 'crash-restart',
      node: <span className="text-warn">restarting in {autoRestart.secondsLeft} s</span>
    })
  if (restartTime !== undefined)
    facts.push({
      key: 'restart',
      node: (
        <button
          type="button"
          title="Change in Settings"
          onClick={onOpenSettings}
          className="underline decoration-border-strong underline-offset-2 transition-colors hover:text-text"
        >
          {restartLabel(nextRestart(restartTime, new Date(now)), new Date(now))}
        </button>
      )
    })

  return (
    <header className="flex items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        {icon && (
          <img
            src={icon}
            alt=""
            draggable={false}
            className="h-9 w-9 shrink-0 rounded-sm [image-rendering:pixelated]"
          />
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 title={server.name} className="truncate text-lg font-semibold leading-6">
              {server.name}
            </h1>
            {ready ? (
              <StatusText status={server.status} />
            ) : (
              <span
                className={`inline-flex items-center gap-[7px] whitespace-nowrap text-[13px] font-medium ${
                  server.installState === 'failed' ? 'text-danger' : 'text-warn'
                }`}
              >
                <StatusMark className={serverDot(server)} />
                {serverStatusText(server)}
              </span>
            )}
          </div>
          <p className="truncate text-[13px] leading-[18px] text-muted">
            {facts.map((fact, i) => (
              <span key={fact.key}>
                {i > 0 && ', '}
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
            <Button disabled={busy || !running} onClick={onRestart}>
              Restart
            </Button>
          )}
          {up ? (
            <Button variant="danger" disabled={busy} onClick={onStop}>
              Stop
            </Button>
          ) : server.status === 'stopping' ? (
            <Button variant="danger" disabled>
              Stopping…
            </Button>
          ) : (
            <Button variant="primary" disabled={busy} onClick={onStart}>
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

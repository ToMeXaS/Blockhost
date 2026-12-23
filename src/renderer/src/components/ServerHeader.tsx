import type { ReactNode } from 'react'
import {
  SERVER_TYPE_LABELS,
  type InstallState,
  type ServerStatus,
  type ServerView
} from '../../../shared/types'
import type { useAutoRestart } from '../hooks/useAutoRestart'
import { useCopy } from '../hooks/useCopy'
import { api, errorMessage } from '../lib/api'
import {
  nextRestart,
  restartLabel,
  serverAddress,
  serverDot,
  serverStatusText,
  runningFor
} from '../lib/format'
import { CopyIcon, FolderIcon, MoreIcon } from './icons'
import { ServerIcon } from './ServerIcon'
import { useToast } from './Toaster'
import { Button, iconButtonClass, Menu, StatusMark } from './ui'

const STATUS_TEXT: Record<ServerStatus, string> = {
  running: 'text-ok-text',
  starting: 'text-warn',
  stopping: 'text-warn',
  stopped: 'text-danger',
  crashed: 'text-danger'
}
const INSTALL_TEXT: Record<InstallState, string> = {
  ready: '',
  installing: 'text-warn',
  failed: 'text-danger'
}

/** The top of every server page: what this server is, how it's doing, and its controls. */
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
  const { copy } = useCopy()
  const ready = server.installState === 'ready'
  const running = server.status === 'running'
  const up = running || server.status === 'starting'
  const restartPending = server.status === 'crashed' && autoRestart.restartAt !== null
  const restartTime = running ? server.dailyRestart?.time : undefined

  const address = serverAddress(server)
  const openFolder = () =>
    void api.openFolder(server.id).catch((err) => toast.error(errorMessage(err)))

  const facts: { key: string; node: ReactNode }[] = []
  if (ready && restartPending)
    facts.push({
      key: 'crash-restart',
      node: <span className="text-warn">restarting in {autoRestart.secondsLeft} s</span>
    })
  facts.push({ key: 'type', node: `${SERVER_TYPE_LABELS[server.type]} ${server.mcVersion}` })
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
  const state = ready ? STATUS_TEXT[server.status] : INSTALL_TEXT[server.installState]

  return (
    <header className="flex items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3.5">
        <ServerIcon serverId={server.id} size={48} />
        <div className="min-w-0">
          <h1 title={server.name} className="truncate text-[22px] font-semibold leading-7">
            {server.name}
          </h1>
          <p className="flex items-center gap-[7px] text-muted">
            <StatusMark className={serverDot(server)} />
            <span className="truncate">
              <span className={`font-medium ${state}`}>{serverStatusText(server)}</span>
              {running &&
                server.runningSince !== undefined &&
                ` for ${runningFor(now - server.runningSince)}`}
              {facts.map((fact) => (
                <span key={fact.key}>, {fact.node}</span>
              ))}
            </span>
          </p>
        </div>
      </div>

      {ready && (
        <div className="flex shrink-0 items-center gap-2">
          <Menu
            label="More actions"
            align="right"
            buttonClassName={iconButtonClass}
            button={<MoreIcon className="h-4 w-4" />}
            items={[
              { label: 'Open server folder', icon: <FolderIcon />, onSelect: openFolder },
              {
                label: 'Copy address',
                icon: <CopyIcon />,
                hint: address,
                onSelect: () => {
                  copy(address)
                  toast.success('Address copied')
                }
              },
              'divider',
              {
                label: 'Force kill',
                icon: <span />,
                hint: 'Available after 30 s of stopping',
                danger: true,
                disabled: !canForceKill,
                onSelect: onForceKill
              }
            ]}
          />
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
            <Button variant="go" disabled={busy} onClick={onStart}>
              Start
            </Button>
          )}
        </div>
      )}
    </header>
  )
}

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { SERVER_TYPE_LABELS, type ServerView } from '../../../shared/types'
import { useStopConfirm } from '../components/ConfirmDialog'
import { ConsolePanel } from '../components/ConsolePanel'
import { HeaderArt } from '../components/HeaderArt'
import {
  ArrowLeftIcon,
  ChipIcon,
  ClockIcon,
  CubeIcon,
  MoreIcon,
  PlayersIcon,
  PowerIcon,
  RestartIcon,
  TagIcon
} from '../components/icons'
import { InstallPanel } from '../components/InstallPanel'
import { ServerIcon } from '../components/ServerIcon'
import { TabBar } from '../components/TabBar'
import { useToast } from '../components/Toaster'
import { Badge, Button, ErrorText, Menu, Notice, pageClass, StatusPill } from '../components/ui'
import { useAutoRestart } from '../hooks/useAutoRestart'
import { useDbStatus } from '../hooks/useDbStatus'
import { useMaxPlayers } from '../hooks/useMaxPlayers'
import { api, ApiCallError, errorMessage } from '../lib/api'
import {
  formatRam,
  nextRestart,
  RESTART_COUNTDOWN_MS,
  restartLabel,
  serverAddress,
  upLabel
} from '../lib/format'
import { tabSectionsFor, type Section } from '../lib/routes'
import { BackupsSection } from './sections/BackupsSection'
import { ConnectSection } from './sections/ConnectSection'
import { ContentSection } from './sections/ContentSection'
import { DatabasesSection } from './sections/DatabasesSection'
import { OverviewSection } from './sections/OverviewSection'
import { PropertiesSection } from './sections/PropertiesSection'
import { SettingsSection } from './sections/SettingsSection'

const FORCE_KILL_AFTER_MS = 30_000

interface Props {
  server: ServerView
  section: Section
  online: string[]
  contentUpdates: number
  onSection: (section: Section) => void
  onAllServers: () => void
  onChanged: () => void
  onDeleted: () => void
}

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-4 w-4 text-faint [&>svg]:h-full [&>svg]:w-full">{icon}</span>
      {children}
    </span>
  )
}

/** The current time, refreshed every `intervalMs` while `active`. */
function useNow(active: boolean, intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [active, intervalMs])
  return now
}

export function ServerPage(props: Props) {
  const { server, section, online, contentUpdates, onSection, onAllServers, onChanged, onDeleted } =
    props
  const toast = useToast()
  const autoRestart = useAutoRestart(server.id)
  const stopConfirm = useStopConfirm()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [missingJava, setMissingJava] = useState<number | null>(null)
  const [showKill, setShowKill] = useState(false)
  const [hasDatabases, setHasDatabases] = useState(false)
  const { status: dbStatus, refresh: refreshDbStatus } = useDbStatus()
  const onDbCountChanged = useCallback((count: number) => setHasDatabases(count > 0), [])
  const { maxPlayers, reload: reloadMaxPlayers } = useMaxPlayers(
    server.id,
    server.status === 'running'
  )

  const isRunning = server.status === 'running'
  const restartTime = isRunning ? server.dailyRestart?.time : undefined
  const counting =
    restartTime !== undefined &&
    nextRestart(restartTime, new Date()).getTime() - Date.now() <= RESTART_COUNTDOWN_MS + 30_000
  const now = useNow(isRunning, counting ? 1000 : 30_000)

  useEffect(() => {
    setShowKill(false)
    if (server.status !== 'stopping') return
    const timer = setTimeout(() => setShowKill(true), FORCE_KILL_AFTER_MS)
    return () => clearTimeout(timer)
  }, [server.status])

  // Another server's answer must not linger while this one's is loading.
  useEffect(() => setHasDatabases(false), [server.id])

  // Re-read on every section change too, in case databases changed elsewhere.
  useEffect(() => {
    let alive = true
    api
      .dbList(server.id)
      .then((list) => {
        if (alive) setHasDatabases(list.length > 0)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [server.id, section])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setMissingJava(null)
    try {
      await action()
    } catch (err) {
      const major =
        err instanceof ApiCallError && err.code === 'JAVA_MISSING' ? err.details?.major : undefined
      // Missing Java stays inline next to its Install button; everything else is a toast.
      if (typeof major === 'number') {
        setMissingJava(major)
        setError(errorMessage(err))
      } else {
        toast.error(errorMessage(err))
      }
    } finally {
      setBusy(false)
    }
  }

  async function openFolder() {
    try {
      await api.openFolder(server.id)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  const ready = server.installState === 'ready'
  const up = server.status === 'starting' || server.status === 'running'
  const address = serverAddress(server)
  // Any start (button, auto-restart, start on launch) waits for the database engine first.
  const waitingForDb =
    hasDatabases &&
    (server.status === 'stopped' || server.status === 'crashed') &&
    (dbStatus?.state === 'installing' || dbStatus?.state === 'starting')
  /** Sections that size themselves to the window instead of scrolling the page. */
  const fills = ready && section === 'console'
  // Config edits can change max-players, so every section change also re-reads it.
  const changed = () => {
    reloadMaxPlayers()
    onChanged()
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <HeaderArt />
      <div className={`${pageClass} relative space-y-4 pb-0`}>
        <button
          type="button"
          onClick={onAllServers}
          className="inline-flex items-center gap-2 text-sm text-text-2 transition-colors hover:text-text"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          All servers
        </button>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <ServerIcon serverId={server.id} size={56} />
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <h1 className="truncate text-[30px] font-bold leading-tight tracking-tight">
                  {server.name}
                </h1>
                {ready ? (
                  <>
                    <StatusPill status={server.status} />
                    {server.status === 'crashed' && autoRestart.restartAt !== null && (
                      <Badge tone="warn">Restarting in {autoRestart.secondsLeft}s…</Badge>
                    )}
                  </>
                ) : (
                  <Badge tone={server.installState === 'failed' ? 'danger' : 'warn'}>
                    {server.installState === 'failed' ? 'Install failed' : 'Installing…'}
                  </Badge>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-text-2">
                <Fact icon={<CubeIcon />}>{SERVER_TYPE_LABELS[server.type]}</Fact>
                <Fact icon={<PlayersIcon />}>
                  {online.length}/{maxPlayers ?? '—'} players
                </Fact>
                <Fact icon={<TagIcon />}>{server.mcVersion}</Fact>
                <Fact icon={<ChipIcon />}>{formatRam(server.ramMb)}</Fact>
                {isRunning && server.runningSince !== undefined && (
                  <Fact icon={<ClockIcon />}>{upLabel(now - server.runningSince)}</Fact>
                )}
                {restartTime !== undefined && (
                  <button
                    type="button"
                    title="Change in Settings"
                    onClick={() => onSection('settings')}
                    className="transition-colors hover:text-text"
                  >
                    <Fact icon={<RestartIcon />}>
                      {restartLabel(nextRestart(restartTime, new Date(now)), new Date(now))}
                    </Fact>
                  </button>
                )}
              </div>
            </div>
          </div>

          {ready && (
            <div className="flex items-center gap-2">
              {server.status === 'crashed' && autoRestart.restartAt !== null && (
                <Button
                  onClick={() =>
                    void autoRestart.cancel().catch((err) => toast.error(errorMessage(err)))
                  }
                >
                  Cancel restart
                </Button>
              )}
              {!up && server.status !== 'stopping' && (
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={() => void run(() => api.start(server.id))}
                >
                  <PowerIcon className="h-4 w-4" />
                  Start server
                </Button>
              )}
              {up && (
                <>
                  <Button
                    disabled={busy || server.status !== 'running'}
                    onClick={() =>
                      stopConfirm.confirm(
                        server,
                        online.length,
                        'restart',
                        () => void run(() => api.restart(server.id))
                      )
                    }
                  >
                    <RestartIcon className="h-4 w-4" />
                    Restart
                  </Button>
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() =>
                      stopConfirm.confirm(
                        server,
                        online.length,
                        'stop',
                        () => void run(() => api.stop(server.id))
                      )
                    }
                  >
                    <PowerIcon className="h-4 w-4" />
                    Stop server
                  </Button>
                </>
              )}
              {server.status === 'stopping' && (
                <Button variant="danger" disabled>
                  Stopping…
                </Button>
              )}
              <Menu
                label="More actions"
                align="right"
                buttonClassName="inline-flex h-9 w-9 items-center justify-center rounded-btn border border-border-strong bg-panel-2 text-text-2 transition-colors hover:bg-nav-active"
                button={<MoreIcon className="h-4 w-4" />}
                items={[
                  {
                    label: 'Force kill',
                    hint: 'Available after 30 s of stopping',
                    danger: true,
                    disabled: !(server.status === 'stopping' && showKill),
                    onSelect: () => void run(() => api.kill(server.id))
                  }
                ]}
              />
            </div>
          )}
        </div>

        {waitingForDb && (
          <Notice tone="info">
            {dbStatus?.state === 'installing'
              ? `Setting up MariaDB… ${dbStatus.progress ?? 0}%`
              : 'Starting database…'}
          </Notice>
        )}

        {error && (
          <div className="space-y-2">
            <ErrorText>{error}</ErrorText>
            {missingJava !== null && (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api.installJava(missingJava)
                    await api.start(server.id)
                  })
                }
              >
                {busy ? `Installing Java ${missingJava}…` : `Install Java ${missingJava} and start`}
              </Button>
            )}
          </div>
        )}

        {ready && (
          <TabBar
            tabs={tabSectionsFor(server.type)}
            active={section}
            contentUpdates={contentUpdates}
            address={address}
            onSelect={onSection}
            onOpenFolder={() => void openFolder()}
          />
        )}
      </div>

      <div className={`relative min-h-0 flex-1 ${fills ? 'overflow-hidden' : 'overflow-auto'}`}>
        <div className={`${pageClass} pt-6 ${fills ? 'h-full pb-5' : ''}`}>
          {!ready ? (
            <InstallPanel
              key={server.installState}
              serverId={server.id}
              initialState={server.installState}
              actions={(state) =>
                state === 'error' ? (
                  <>
                    <Button
                      variant="primary"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await api.retryInstall(server.id)
                          onChanged()
                        })
                      }
                    >
                      Retry install
                    </Button>
                    <Button
                      variant="danger"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await api.removeServer(server.id, false)
                          onDeleted()
                        })
                      }
                    >
                      Delete
                    </Button>
                  </>
                ) : null
              }
            />
          ) : (
            <>
              {section === 'overview' && (
                <OverviewSection
                  server={server}
                  online={online}
                  maxPlayers={maxPlayers}
                  onSection={onSection}
                  onChanged={changed}
                  onMaxPlayersChanged={reloadMaxPlayers}
                />
              )}
              {section === 'console' && <ConsolePanel server={server} className="h-full" />}
              {section === 'content' && <ContentSection server={server} />}
              {section === 'properties' && (
                <PropertiesSection server={server} onChanged={changed} />
              )}
              {section === 'settings' && (
                <SettingsSection
                  server={server}
                  online={online}
                  maxPlayers={maxPlayers}
                  onChanged={changed}
                  onDeleted={onDeleted}
                />
              )}
              {section === 'backups' && <BackupsSection server={server} onChanged={changed} />}
              {section === 'databases' && (
                <DatabasesSection
                  server={server}
                  status={dbStatus}
                  refreshStatus={refreshDbStatus}
                  onCountChanged={onDbCountChanged}
                />
              )}
              {section === 'connect' && <ConnectSection server={server} onChanged={changed} />}
            </>
          )}
        </div>
      </div>
      {stopConfirm.dialog}
    </div>
  )
}

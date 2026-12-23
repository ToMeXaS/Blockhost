import { useCallback, useEffect, useState } from 'react'
import type { ServerView } from '../../../shared/types'
import { useStopConfirm } from '../components/ConfirmDialog'
import { ConsolePanel } from '../components/ConsolePanel'
import { InstallPanel } from '../components/InstallPanel'
import { SectionTabs } from '../components/SectionTabs'
import { ServerHeader } from '../components/ServerHeader'
import { useToast } from '../components/Toaster'
import { Button, ErrorText, Notice, pageClass } from '../components/ui'
import { useAutoRestart } from '../hooks/useAutoRestart'
import { useDbStatus } from '../hooks/useDbStatus'
import { useMaxPlayers } from '../hooks/useMaxPlayers'
import { api, ApiCallError, errorMessage } from '../lib/api'
import { nextRestart, RESTART_COUNTDOWN_MS } from '../lib/format'
import type { Section } from '../lib/routes'
import { BackupsSection } from './sections/BackupsSection'
import { ContentSection } from './sections/ContentSection'
import { DatabasesSection } from './sections/DatabasesSection'
import { InviteSection } from './sections/InviteSection'
import { OverviewSection } from './sections/OverviewSection'
import { SettingsSection } from './sections/SettingsSection'

const FORCE_KILL_AFTER_MS = 30_000

interface Props {
  server: ServerView
  section: Section
  /** Plugin or mod updates available for this server. */
  contentUpdates: number
  online: string[]
  onSection: (section: Section) => void
  onChanged: () => void
  onDeleted: () => void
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
  const { server, section, contentUpdates, online, onSection, onChanged, onDeleted } = props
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

  const start = () => void run(() => api.start(server.id))

  const ready = server.installState === 'ready'
  // Any start (button, auto-restart, start on launch) waits for the database engine first.
  const waitingForDb =
    hasDatabases &&
    (server.status === 'stopped' || server.status === 'crashed') &&
    (dbStatus?.state === 'installing' || dbStatus?.state === 'starting')
  /** Sections that size themselves to the window instead of scrolling the page. */
  const fills = ready && (section === 'console' || section === 'settings')
  // Config edits can change max-players, so every section change also re-reads it.
  const changed = () => {
    reloadMaxPlayers()
    onChanged()
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* The extra 6px matches the scrollbar space the page area below reserves. */}
      <div className="border-b border-border pr-1.5">
        <div className={`${pageClass} space-y-3 !pb-0 !pt-4`}>
          <ServerHeader
            server={server}
            now={now}
            busy={busy}
            canForceKill={server.status === 'stopping' && showKill}
            autoRestart={autoRestart}
            onStart={start}
            onStop={() =>
              stopConfirm.confirm(
                server,
                online.length,
                'stop',
                () => void run(() => api.stop(server.id))
              )
            }
            onRestart={() =>
              stopConfirm.confirm(
                server,
                online.length,
                'restart',
                () => void run(() => api.restart(server.id))
              )
            }
            onForceKill={() => void run(() => api.kill(server.id))}
            onOpenSettings={() => onSection('settings')}
          />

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
                  {busy
                    ? `Installing Java ${missingJava}…`
                    : `Install Java ${missingJava} and start`}
                </Button>
              )}
            </div>
          )}

          {ready ? (
            <SectionTabs
              type={server.type}
              section={section}
              contentUpdates={contentUpdates}
              onSection={onSection}
            />
          ) : (
            <div className="h-1" />
          )}
        </div>
      </div>

      <div
        className={`relative min-h-0 flex-1 [scrollbar-gutter:stable] ${fills ? 'overflow-hidden' : 'overflow-auto'}`}
      >
        <div
          className={`${pageClass} ${fills ? 'h-full' : ''} ${section === 'settings' ? '!pb-0' : ''}`}
        >
          {!ready ? (
            <InstallPanel
              key={server.installState}
              serverId={server.id}
              type={server.type}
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
                      Try again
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
                      Remove this server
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
                  maxPlayers={maxPlayers}
                  busy={busy}
                  onStart={start}
                  onSection={onSection}
                />
              )}
              {section === 'console' && <ConsolePanel server={server} className="h-full" />}
              {section === 'content' && <ContentSection server={server} />}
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
              {section === 'connect' && <InviteSection server={server} onChanged={changed} />}
            </>
          )}
        </div>
      </div>
      {stopConfirm.dialog}
    </div>
  )
}

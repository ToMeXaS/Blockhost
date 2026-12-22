import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  autoRestartEnabled,
  confirmStopEnabled,
  type BackupList,
  type ServerPatch,
  type ServerView,
  type SystemInfo
} from '../../../../shared/types'
import { ServerListingCard } from '../../components/ServerListingCard'
import { useToast } from '../../components/Toaster'
import { Button, Card, Field, inputClass, Switch } from '../../components/ui'
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges'
import { api, errorMessage } from '../../lib/api'
import { withProperty } from '../../lib/dashboard'
import { formatBytes, formatRam, maxRamMb } from '../../lib/format'

const IDLE_KEY = 'player-idle-timeout'
const DEFAULT_RESTART_TIME = '04:00'
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

/** Commits a field on Enter by blurring it, so onBlur is the one place that saves. */
const blurOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur()
}

function SettingGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="pb-1 text-[11px] font-semibold uppercase tracking-wider text-faint">{label}</p>
      <div>{children}</div>
    </div>
  )
}

function SettingRow({
  title,
  helper,
  children
}: {
  title: string
  helper: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex min-h-[64px] items-center justify-between gap-6 border-t border-border py-3 first:border-t-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-text">{title}</p>
        <p className="mt-0.5 text-[13px] text-muted">{helper}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">{children}</div>
    </div>
  )
}

type BehaviorKey =
  'autoRestart' | 'startOnLaunch' | 'dailyRestart' | 'confirmStop' | 'optimizedFlags'

interface Props {
  server: ServerView
  online: string[]
  maxPlayers: number | null
  onChanged: () => void
  onDeleted: () => void
}

export function SettingsSection({ server, online, maxPlayers, onChanged, onDeleted }: Props) {
  const toast = useToast()
  const [sys, setSys] = useState<SystemInfo | null>(null)
  const [ramMb, setRamMb] = useState(server.ramMb)
  const [limitOn, setLimitOn] = useState(server.diskLimitMb !== undefined)
  const [limitGb, setLimitGb] = useState(String((server.diskLimitMb ?? 10_240) / 1024))
  const [jvmArgs, setJvmArgs] = useState(server.jvmArgs.join(' '))
  const [javaPath, setJavaPath] = useState<string | undefined>(server.javaPath)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [keepFiles, setKeepFiles] = useState(true)
  const [backups, setBackups] = useState<BackupList | null>(null)
  const [deleteBackups, setDeleteBackups] = useState(false)
  const [databaseCount, setDatabaseCount] = useState(0)
  const [deleteDatabases, setDeleteDatabases] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [autoRestart, setAutoRestart] = useState(autoRestartEnabled(server))
  const [startOnLaunch, setStartOnLaunch] = useState(server.startOnLaunch === true)
  const [dailyOn, setDailyOn] = useState(server.dailyRestart !== undefined)
  const [dailyTime, setDailyTime] = useState(server.dailyRestart?.time ?? DEFAULT_RESTART_TIME)
  const [savedDailyTime, setSavedDailyTime] = useState(server.dailyRestart?.time)
  const [confirmStop, setConfirmStop] = useState(confirmStopEnabled(server))
  const [optimizedFlags, setOptimizedFlags] = useState(server.optimizedFlags === true)
  const [idle, setIdle] = useState('')
  const [savedIdle, setSavedIdle] = useState<string | null>(null)
  const [idleReadFailed, setIdleReadFailed] = useState(false)
  /** Behavior rows with a save in flight; each row only blocks itself. */
  const [savingKeys, setSavingKeys] = useState<ReadonlySet<BehaviorKey>>(new Set())

  useEffect(() => {
    api
      .systemInfo()
      .then(setSys)
      .catch(() => {})
  }, [])

  useEffect(() => {
    let alive = true
    api
      .readProperties(server.id)
      .then((entries) => {
        if (!alive) return
        const value = entries.find((e) => e.key === IDLE_KEY)?.value.trim() || '0'
        setIdle(value)
        setSavedIdle(value)
      })
      .catch(() => {
        if (alive) setIdleReadFailed(true)
      })
    return () => {
      alive = false
    }
  }, [server.id])

  const limitValue = Number(limitGb)
  const limitValid = Number.isInteger(limitValue) && limitValue >= 1 && limitValue <= 10_240
  const diskLimitMb = limitOn ? limitValue * 1024 : undefined
  const dirty =
    ramMb !== server.ramMb ||
    diskLimitMb !== server.diskLimitMb ||
    jvmArgs.split(/\s+/).filter(Boolean).join(' ') !== server.jvmArgs.join(' ') ||
    javaPath !== server.javaPath
  useUnsavedChanges(dirty ? 1 : 0)
  const stopped = server.status === 'stopped' || server.status === 'crashed'
  const up = server.status === 'running' || server.status === 'starting'
  const ramMax = Math.max(sys ? maxRamMb(sys.totalRamMb) : 16384, server.ramMb)

  async function save() {
    setSaving(true)
    try {
      const result = await api.updateServer(server.id, {
        ramMb,
        diskLimitMb: diskLimitMb ?? null,
        jvmArgs: jvmArgs.split(/\s+/).filter(Boolean),
        javaPath: javaPath ?? null
      })
      toast.success(stopped ? 'Saved.' : 'Saved. Changes apply the next time the server starts.')
      if (result.warning) toast.warn(result.warning)
      onChanged()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  /** Saves a behavior change right away; `revert` undoes the optimistic local state on error. */
  async function saveBehavior(key: BehaviorKey, patch: ServerPatch, revert: () => void) {
    setSavingKeys((keys) => new Set(keys).add(key))
    try {
      await api.updateServer(server.id, patch)
      onChanged()
    } catch (err) {
      revert()
      toast.error(errorMessage(err))
    } finally {
      setSavingKeys((keys) => {
        const next = new Set(keys)
        next.delete(key)
        return next
      })
    }
  }

  function saveDailyRestart(on: boolean) {
    const prevTime = dailyTime
    const time = on ? DEFAULT_RESTART_TIME : dailyTime
    setDailyOn(on)
    setDailyTime(time)
    setSavedDailyTime(on ? time : undefined)
    void saveBehavior('dailyRestart', { dailyRestart: on ? { time } : null }, () => {
      setDailyOn(!on)
      setDailyTime(prevTime)
      setSavedDailyTime(on ? undefined : prevTime)
    })
  }

  function saveDailyTime() {
    if (!TIME_PATTERN.test(dailyTime)) {
      setDailyTime(savedDailyTime ?? DEFAULT_RESTART_TIME)
      return
    }
    if (dailyTime === savedDailyTime) return
    const prev = savedDailyTime
    setSavedDailyTime(dailyTime)
    void saveBehavior('dailyRestart', { dailyRestart: { time: dailyTime } }, () => {
      setSavedDailyTime(prev)
      setDailyTime(prev ?? DEFAULT_RESTART_TIME)
    })
  }

  async function saveIdle() {
    if (savedIdle === null) return
    const text = idle.trim()
    const minutes = Number(text)
    if (!/^\d+$/.test(text) || minutes > 1440) {
      toast.error('Enter a number of minutes from 0 to 1440.')
      return
    }
    const value = String(minutes)
    setIdle(value)
    if (value === savedIdle) return
    try {
      const entries = await api.readProperties(server.id)
      await api.writeProperties(server.id, withProperty(entries, IDLE_KEY, value))
      setSavedIdle(value)
      onChanged()
    } catch (err) {
      setIdle(savedIdle)
      toast.error(errorMessage(err))
    }
  }

  async function browseJava() {
    const picked = await api.pickJava()
    if (picked) setJavaPath(picked)
  }

  async function remove() {
    setDeleting(true)
    try {
      await api.removeServer(
        server.id,
        keepFiles,
        deleteBackups && backups !== null && backups.items.length > 0,
        deleteDatabases && databaseCount > 0
      )
      onDeleted()
    } catch (err) {
      toast.error(errorMessage(err))
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-4">
      <ServerListingCard
        server={server}
        online={online}
        maxPlayers={maxPlayers}
        onChanged={onChanged}
      />

      <Card title="Behavior">
        <div className="space-y-5">
          <SettingGroup label="Startup and restarts">
            <SettingRow
              title="Restart automatically if it crashes"
              helper="Waits 5 seconds, up to 3 times in 10 minutes."
            >
              <Switch
                label="Restart automatically if it crashes"
                checked={autoRestart}
                disabled={savingKeys.has('autoRestart')}
                onChange={(on) => {
                  setAutoRestart(on)
                  void saveBehavior('autoRestart', { autoRestart: on }, () => setAutoRestart(!on))
                }}
              />
            </SettingRow>
            <SettingRow
              title="Start when Blockhost opens"
              helper="Starts this server every time you open Blockhost."
            >
              <Switch
                label="Start when Blockhost opens"
                checked={startOnLaunch}
                disabled={savingKeys.has('startOnLaunch')}
                onChange={(on) => {
                  setStartOnLaunch(on)
                  void saveBehavior('startOnLaunch', { startOnLaunch: on }, () =>
                    setStartOnLaunch(!on)
                  )
                }}
              />
            </SettingRow>
            <SettingRow
              title="Restart every day"
              helper="Players get a warning 5 minutes, 1 minute and 10 seconds before. Skipped if the server isn't running."
            >
              {dailyOn && (
                <input
                  type="time"
                  aria-label="Daily restart time"
                  className={`${inputClass} w-[120px] font-mono`}
                  step={60}
                  value={dailyTime}
                  onChange={(e) => setDailyTime(e.target.value)}
                  onBlur={saveDailyTime}
                  onKeyDown={blurOnEnter}
                />
              )}
              <Switch
                label="Restart every day"
                checked={dailyOn}
                disabled={savingKeys.has('dailyRestart')}
                onChange={saveDailyRestart}
              />
            </SettingRow>
          </SettingGroup>

          <SettingGroup label="Players">
            <SettingRow
              title="Ask before stopping with players online"
              helper="Asks before Stop or Restart while someone is playing."
            >
              <Switch
                label="Ask before stopping with players online"
                checked={confirmStop}
                disabled={savingKeys.has('confirmStop')}
                onChange={(on) => {
                  setConfirmStop(on)
                  void saveBehavior('confirmStop', { confirmStop: on }, () => setConfirmStop(!on))
                }}
              />
            </SettingRow>
            <SettingRow
              title="Kick idle players"
              helper={
                idleReadFailed
                  ? "Couldn't read server.properties."
                  : `0 turns it off.${up ? ' Applies after a restart.' : ''}`
              }
            >
              <input
                type="number"
                aria-label="Kick idle players after minutes"
                className={`${inputClass} w-[90px] font-mono`}
                min={0}
                max={1440}
                step={1}
                disabled={savedIdle === null}
                value={idle}
                onChange={(e) => setIdle(e.target.value)}
                onBlur={() => void saveIdle()}
                onKeyDown={blurOnEnter}
              />
              <span className="text-sm text-text-2">minutes</span>
            </SettingRow>
          </SettingGroup>
        </div>
      </Card>

      <Card
        title="Memory, disk & Java"
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              void api.openFolder(server.id).catch((err) => toast.error(errorMessage(err)))
            }
          >
            Open server folder
          </Button>
        }
      >
        <div className="space-y-4">
          <Field label={`Memory: ${formatRam(ramMb)}`}>
            <input
              type="range"
              className="accent-accent w-full"
              min={1024}
              max={ramMax}
              step={512}
              value={ramMb}
              onChange={(e) => setRamMb(Number(e.target.value))}
            />
          </Field>

          <Field
            label="Disk limit"
            hint={
              limitOn && !limitValid
                ? 'Enter a whole number of GB between 1 and 10240.'
                : 'Warns when the server folder gets close, and stops it from starting once it is over.'
            }
          >
            <div className="flex items-center gap-3">
              <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm text-text-2">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={limitOn}
                  onChange={(e) => setLimitOn(e.target.checked)}
                />
                Limit disk usage
              </label>
              <div className="w-28">
                <input
                  type="number"
                  aria-label="Disk limit in GB"
                  className={`${inputClass} font-mono disabled:opacity-50`}
                  min={1}
                  max={10_240}
                  step={1}
                  disabled={!limitOn}
                  value={limitGb}
                  onChange={(e) => setLimitGb(e.target.value)}
                />
              </div>
              <span className="text-sm text-text-2">GB</span>
            </div>
          </Field>

          <Field
            label="Java"
            hint={
              javaPath
                ? 'Using a custom Java. Make sure its version matches what this Minecraft version needs.'
                : 'Blockhost downloads and uses the right Java version automatically.'
            }
          >
            <div className="flex gap-2">
              <input
                className={`${inputClass} font-mono`}
                readOnly
                value={javaPath ?? 'Automatic (Eclipse Temurin)'}
              />
              <Button onClick={() => void browseJava()}>Browse…</Button>
              {javaPath && <Button onClick={() => setJavaPath(undefined)}>Use automatic</Button>}
            </div>
          </Field>

          <div className="flex items-center justify-between gap-6">
            <div className="min-w-0">
              <p className="text-sm font-medium text-text">Optimized JVM flags</p>
              <p className="mt-0.5 text-[13px] text-muted">
                Uses Aikar's recommended garbage-collection flags. Your extra arguments below still
                apply and take priority.
              </p>
            </div>
            <Switch
              label="Optimized JVM flags"
              checked={optimizedFlags}
              disabled={savingKeys.has('optimizedFlags')}
              onChange={(on) => {
                setOptimizedFlags(on)
                void saveBehavior('optimizedFlags', { optimizedFlags: on }, () =>
                  setOptimizedFlags(!on)
                )
              }}
            />
          </div>

          <Field
            label="Extra JVM arguments"
            hint="Advanced. Separate with spaces, e.g. -XX:+UseG1GC"
          >
            <input
              className={`${inputClass} font-mono`}
              value={jvmArgs}
              onChange={(e) => setJvmArgs(e.target.value)}
              placeholder="-XX:+UseG1GC"
            />
          </Field>

          <div className="flex justify-end">
            <Button
              variant="primary"
              disabled={!dirty || saving || (limitOn && !limitValid)}
              onClick={() => void save()}
            >
              {saving ? 'Saving…' : 'Save settings'}
            </Button>
          </div>
        </div>
      </Card>

      <section className="rounded-card border border-bad-border bg-bad-bg/40 p-5 space-y-3">
        <h3 className="text-[15px] font-semibold text-danger">Delete server</h3>
        {!confirmDelete ? (
          <Button
            variant="danger"
            disabled={!stopped}
            onClick={() => {
              setConfirmDelete(true)
              setDeleteBackups(false)
              setBackups(null)
              setDeleteDatabases(false)
              setDatabaseCount(0)
              api
                .backupsList(server.id)
                .then(setBackups)
                .catch(() => setBackups(null))
              api
                .dbList(server.id)
                .then((list) => setDatabaseCount(list.length))
                .catch(() => setDatabaseCount(0))
            }}
          >
            Delete…
          </Button>
        ) : (
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-sm text-text-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={keepFiles}
                onChange={(e) => setKeepFiles(e.target.checked)}
              />
              Keep the world and files on disk ({server.dir})
            </label>
            {backups && backups.items.length > 0 && (
              <label className="flex items-center gap-2 text-sm text-text-2">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={deleteBackups}
                  onChange={(e) => setDeleteBackups(e.target.checked)}
                />
                Also delete {backups.items.length}{' '}
                {backups.items.length === 1 ? 'backup' : 'backups'} (
                {formatBytes(backups.items.reduce((sum, b) => sum + b.bytes, 0))})
              </label>
            )}
            {databaseCount > 0 && (
              <label className="flex items-center gap-2 text-sm text-text-2">
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={deleteDatabases}
                  onChange={(e) => setDeleteDatabases(e.target.checked)}
                />
                Also delete its databases ({databaseCount})
              </label>
            )}
            <div className="flex gap-2">
              <Button variant="danger" disabled={deleting} onClick={() => void remove()}>
                {keepFiles ? 'Remove from Blockhost' : 'Delete server and files'}
              </Button>
              <Button
                onClick={() => {
                  setConfirmDelete(false)
                  setDeleteBackups(false)
                  setDeleteDatabases(false)
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
        {!stopped && <p className="text-xs text-faint">Stop the server before deleting it.</p>}
      </section>
    </div>
  )
}

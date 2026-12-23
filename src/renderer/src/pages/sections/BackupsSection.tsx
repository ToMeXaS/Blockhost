import { useEffect, useState } from 'react'
import {
  BACKUP_INTERVALS,
  DEFAULT_BACKUP_SETTINGS,
  type BackupInfo,
  type BackupKind,
  type BackupLocation,
  type ServerView
} from '../../../../shared/types'
import { Dialog } from '../../components/ConfirmDialog'
import { MoreIcon } from '../../components/icons'
import {
  Button,
  Card,
  EmptyState,
  ErrorText,
  Field,
  inputClass,
  listClass,
  listRowClass,
  Menu,
  Notice,
  PageTitle,
  readableClass,
  rowMenuClass,
  Select,
  TextLink
} from '../../components/ui'
import { useToast } from '../../components/Toaster'
import { useBackups } from '../../hooks/useBackups'
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges'
import { api, errorMessage } from '../../lib/api'
import { firstFreePort } from '../../lib/ports'
import { freeServerName } from '../../lib/serverName'
import { backupHint, dayTime, formatAgo, formatBytes } from '../../lib/format'

const KIND_LABEL: Record<BackupKind, string> = {
  manual: 'Made by you',
  auto: 'Automatic',
  'pre-restore': 'Made before restoring another one',
  'pre-update': 'Made before changing the version'
}

type Pending =
  | { action: 'restore'; backup: BackupInfo }
  | { action: 'delete'; backup: BackupInfo }
  | { action: 'restoreAsNew'; backup: BackupInfo; name: string; dir: string; port: string }

interface Props {
  server: ServerView
  onChanged: () => void
}

/** A server's backups, making and restoring them, and when they are made automatically. */
export function BackupsSection({ server, onChanged }: Props) {
  const toast = useToast()
  const { list, progress, error: loadError, clearProgress } = useBackups(server.id)
  const settings = server.backup ?? DEFAULT_BACKUP_SETTINGS
  const [interval, setIntervalHours] = useState<number | null>(settings.intervalHours)
  const [keep, setKeep] = useState(String(settings.keep))
  const [location, setLocation] = useState<BackupLocation | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    api
      .backupsLocation()
      .then(setLocation)
      .catch(() => {})
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const stopped = server.status === 'stopped' || server.status === 'crashed'
  const keepValue = Number(keep)
  const keepValid = Number.isInteger(keepValue) && keepValue >= 1 && keepValue <= 100
  const scheduleDirty = interval !== settings.intervalHours || keepValue !== settings.keep
  useUnsavedChanges(scheduleDirty ? 1 : 0)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      clearProgress()
      setBusy(false)
    }
  }

  const backUpNow = () =>
    run(async () => {
      await api.backupsCreate(server.id)
      toast.success('Backup created.')
    })

  const saveSchedule = () =>
    run(async () => {
      await api.updateServer(server.id, { backup: { intervalHours: interval, keep: keepValue } })
      toast.success('Saved.')
      onChanged()
    })

  const startRestoreAsNew = (backup: BackupInfo) =>
    run(async () => {
      const [info, meta, servers] = await Promise.all([
        api.systemInfo(),
        api.backupsMeta(server.id, backup.file),
        api.listServers()
      ])
      if (!meta) {
        toast.error(
          'Blockhost didn’t make this backup, so it can only be restored over this server.'
        )
        return
      }
      const name = freeServerName(`${meta.server.name} (restored)`.slice(0, 44), servers)
      const slug = name.replace(/[^\w.-]+/g, '-').replace(/-+$/, '')
      setPending({
        action: 'restoreAsNew',
        backup,
        name,
        dir: `${info.defaultServersDir}\\${slug}`,
        port: String(firstFreePort(server.port + 1, servers))
      })
    })

  const confirm = () =>
    run(async () => {
      if (!pending) return
      if (pending.action === 'delete') {
        await api.backupsDelete(server.id, pending.backup.file)
        toast.success('Backup deleted.')
      } else if (pending.action === 'restore') {
        await api.backupsRestore(server.id, pending.backup.file)
        toast.success('Backup restored. How the server was before is saved as a backup too.')
        onChanged()
      } else {
        const rec = await api.backupsRestoreAsNew(server.id, pending.backup.file, {
          name: pending.name,
          dir: pending.dir,
          port: Number(pending.port)
        })
        toast.success(`${rec.name} is ready. It’s in the list on the left.`)
        onChanged()
      }
      setPending(null)
    })

  const changeLocation = (reset: boolean) =>
    run(async () => {
      setLocation(await (reset ? api.backupsResetLocation() : api.backupsPickLocation()))
    })

  const items = list?.items ?? []
  const working = busy || progress !== null
  // A restore first backs up the current state, so its progress runs twice.
  const progressLabel =
    progress?.op === 'restore'
      ? 'Restoring the backup'
      : pending?.action === 'restore'
        ? 'Saving how the server is now'
        : 'Backing up'
  const next =
    list && settings.intervalHours !== null && server.status === 'running'
      ? backupHint({ ...list, lastAutoFailure: null }, settings.intervalHours, true, now).text
      : null

  return (
    <div className={`${readableClass} space-y-3 pb-2`}>
      <PageTitle
        title="Backups"
        description={`Copies of the whole server, without its logs.${
          stopped ? '' : ' Stop the server to restore one.'
        }`}
        actions={
          <>
            <Button
              onClick={() =>
                void api.backupsOpenFolder(server.id).catch((e) => toast.error(errorMessage(e)))
              }
            >
              Open folder
            </Button>
            <Button variant="primary" disabled={working} onClick={() => void backUpNow()}>
              Back up now
            </Button>
          </>
        }
      />

      {list?.lastAutoFailure && (
        <Notice tone="warn">
          The last automatic backup failed {formatAgo(now - Date.parse(list.lastAutoFailure.at))}:{' '}
          {list.lastAutoFailure.message}
        </Notice>
      )}
      {loadError && <ErrorText>{loadError}</ErrorText>}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold">Automatic backups</h3>
            <p className="mt-0.5 text-[13px] text-muted">
              {next ? `${next}. ` : ''}Only made while the server is running.
            </p>
          </div>
          <div className="flex items-center gap-2.5 text-text-2">
            <Select
              className="w-40"
              aria-label="Back up automatically"
              value={interval === null ? '' : String(interval)}
              onChange={(v) => setIntervalHours(v ? Number(v) : null)}
              options={[
                { value: '', label: 'Off' },
                ...BACKUP_INTERVALS.map((h) => ({
                  value: String(h),
                  label: h === 1 ? 'Every hour' : `Every ${h} hours`
                }))
              ]}
            />
            {interval !== null && (
              <>
                keep the last
                <input
                  type="number"
                  aria-label="Automatic backups to keep"
                  className={`${inputClass} !w-[68px]`}
                  min={1}
                  max={100}
                  value={keep}
                  onChange={(e) => setKeep(e.target.value)}
                />
              </>
            )}
          </div>
        </div>
        {scheduleDirty && (
          <div className="mt-3 flex items-center gap-2 border-t border-border pt-3">
            <p className={`flex-1 text-[13px] ${keepValid ? 'text-muted' : 'text-danger'}`}>
              {!keepValid
                ? 'Keep between 1 and 100 automatic backups.'
                : interval === null
                  ? 'Backups you already have are kept.'
                  : 'Older automatic ones are deleted. Backups made by you never are.'}
            </p>
            <Button
              disabled={busy}
              onClick={() => {
                setIntervalHours(settings.intervalHours)
                setKeep(String(settings.keep))
              }}
            >
              Discard
            </Button>
            <Button
              variant="primary"
              disabled={!keepValid || busy}
              onClick={() => void saveSchedule()}
            >
              Save changes
            </Button>
          </div>
        )}
      </Card>

      {progress && !pending && <Progress label={progressLabel} percent={progress.percent} panel />}

      {list === null && !loadError ? (
        <p className="text-muted">Loading…</p>
      ) : items.length === 0 ? (
        !loadError &&
        !progress && (
          <Card>
            <EmptyState>
              No backups yet. Make one before you try something risky, or let Blockhost make them
              for you.
            </EmptyState>
          </Card>
        )
      ) : (
        <ul className={listClass}>
          {items.map((backup) => (
            <li key={backup.file} className={listRowClass}>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{dayTime(backup.createdAt, now)}</p>
                <p className="text-[13px] text-muted">{KIND_LABEL[backup.kind]}</p>
              </div>
              <span className="text-[13px] text-muted">{formatBytes(backup.bytes)}</span>
              <Button
                size="sm"
                disabled={!stopped || working}
                title={stopped ? undefined : 'Stop the server first'}
                onClick={() => setPending({ action: 'restore', backup })}
              >
                Restore
              </Button>
              <Menu
                label={`More for the backup from ${dayTime(backup.createdAt, now)}`}
                align="right"
                buttonClassName={rowMenuClass}
                button={<MoreIcon className="h-4 w-4" />}
                items={[
                  {
                    label: 'Restore as a new server',
                    hint: 'This server stays as it is',
                    disabled: working,
                    onSelect: () => void startRestoreAsNew(backup)
                  },
                  {
                    label: 'Show in folder',
                    onSelect: () =>
                      void api
                        .backupsReveal(server.id, backup.file)
                        .catch((e) => toast.error(errorMessage(e)))
                  },
                  'divider',
                  {
                    label: 'Delete',
                    danger: true,
                    disabled: working,
                    onSelect: () => setPending({ action: 'delete', backup })
                  }
                ]}
              />
            </li>
          ))}
        </ul>
      )}

      {location && (
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-0.5 pt-1 text-[13px] text-muted">
          <span className="min-w-0">
            Saved in <span className="break-all font-mono text-xs text-text-2">{location.dir}</span>{' '}
            for all servers.
          </span>
          <TextLink disabled={working} onClick={() => void changeLocation(false)}>
            Change folder
          </TextLink>
          {!location.isDefault && (
            <TextLink disabled={working} onClick={() => void changeLocation(true)}>
              Use the default
            </TextLink>
          )}
        </p>
      )}

      {pending && (
        <Dialog
          title={DIALOG_TITLES[pending.action]}
          width={pending.action === 'restoreAsNew' ? 480 : 420}
          onCancel={working ? null : () => setPending(null)}
        >
          <div className="mt-2 space-y-4 text-text-2">
            <p>
              {pending.action === 'delete' &&
                `The one from ${dayTime(pending.backup.createdAt, now)}, ${formatBytes(pending.backup.bytes)}. You can’t undo this.`}
              {pending.action === 'restore' &&
                `The server goes back to how it was ${dayTime(pending.backup.createdAt, now).replace(/^(Today|Yesterday)/, (d) => d.toLowerCase())}. How it is now is saved as a backup first.`}
              {pending.action === 'restoreAsNew' &&
                `Makes a second server from the backup of ${dayTime(pending.backup.createdAt, now).replace(/^(Today|Yesterday)/, (d) => d.toLowerCase())}. This one stays as it is.`}
            </p>
            {pending.action === 'restoreAsNew' && (
              <>
                <div className="grid grid-cols-[1fr_110px] gap-3">
                  <Field label="Name">
                    <input
                      aria-label="Name"
                      className={inputClass}
                      disabled={working}
                      value={pending.name}
                      onChange={(e) => setPending({ ...pending, name: e.target.value })}
                    />
                  </Field>
                  <Field label="Port">
                    <input
                      type="number"
                      aria-label="Port"
                      className={inputClass}
                      disabled={working}
                      value={pending.port}
                      onChange={(e) => setPending({ ...pending, port: e.target.value })}
                    />
                  </Field>
                </div>
                <Field label="Folder" hint="A new folder, or an empty one.">
                  <input
                    aria-label="Folder"
                    className={`${inputClass} font-mono !text-[13px]`}
                    disabled={working}
                    spellCheck={false}
                    value={pending.dir}
                    onChange={(e) => setPending({ ...pending, dir: e.target.value })}
                  />
                </Field>
              </>
            )}
            {progress && <Progress label={progressLabel} percent={progress.percent} />}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button autoFocus disabled={working} onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button
              variant={pending.action === 'delete' ? 'danger-solid' : 'primary'}
              disabled={working}
              onClick={() => void confirm()}
            >
              {pending.action === 'delete'
                ? 'Delete backup'
                : pending.action === 'restore'
                  ? 'Restore backup'
                  : 'Make the server'}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

const DIALOG_TITLES: Record<Pending['action'], string> = {
  delete: 'Delete this backup?',
  restore: 'Restore this backup?',
  restoreAsNew: 'Restore as a new server'
}

function Progress({
  label,
  percent,
  panel = false
}: {
  label: string
  percent: number
  panel?: boolean
}) {
  return (
    <div className={`space-y-2 ${panel ? 'rounded-card bg-panel px-4 py-3' : ''}`}>
      <div className="flex justify-between text-[13px]">
        <span>{label}</span>
        <span className="text-muted">{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="h-1.5 overflow-hidden rounded-[2px] bg-border"
      >
        <span
          className="block h-full bg-mark transition-[width]"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  )
}

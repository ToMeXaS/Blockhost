import type { ServerView } from '../../../shared/types'
import { useBackupHint } from '../hooks/useBackupHint'
import { useDiskUsage } from '../hooks/useDiskUsage'
import { fillLevel, formatBytes } from '../lib/format'

const BAR_COLOR = { ok: 'bg-faint', warn: 'bg-warn', over: 'bg-danger' } as const

function Bar({ label, ratio }: { label: string; ratio: number }) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(1, ratio) * 100)}
      className="h-1 overflow-hidden rounded-full bg-border"
    >
      <span
        className={`block h-full rounded-full ${BAR_COLOR[fillLevel(ratio)]}`}
        style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }}
      />
    </div>
  )
}

/** Only what needs attention: how close the server is to its disk limit, and failed backups. */
export function DiskWarnings({ server }: { server: ServerView }) {
  const usage = useDiskUsage(server.id)
  const backup = useBackupHint(server)
  const limitBytes = server.diskLimitMb === undefined ? null : server.diskLimitMb * 1024 ** 2
  const ratio = limitBytes === null || !usage ? null : usage.serverBytes / limitBytes
  if (ratio === null && !backup?.warn) return null
  return (
    <div className="space-y-1.5 border-t border-border-soft pt-2.5">
      {ratio !== null && usage && limitBytes !== null && (
        <>
          <div className="flex justify-between gap-2 text-muted">
            <span>Disk limit</span>
            <span>
              <span className="text-text">{formatBytes(usage.serverBytes)}</span> of{' '}
              {formatBytes(limitBytes)}
            </span>
          </div>
          <Bar label="Disk limit used" ratio={ratio} />
          {ratio >= 1 && <p className="text-danger">Over the limit, so the server can’t start.</p>}
        </>
      )}
      {backup?.warn && <p className="text-warn">{backup.text}</p>}
    </div>
  )
}

/** "58 GB free on C:", amber once the drive is nearly full. */
export function DiskFree({ server }: { server: ServerView }) {
  const usage = useDiskUsage(server.id)
  if (!usage || usage.totalBytes <= 0) return null
  const nearlyFull = fillLevel(1 - usage.freeBytes / usage.totalBytes) !== 'ok'
  const sizes = [
    `This server uses ${formatBytes(usage.serverBytes)}`,
    ...(usage.backupsBytes ? [`its backups use ${formatBytes(usage.backupsBytes)}`] : [])
  ]
  return (
    <span title={sizes.join(', ')} className={nearlyFull ? 'text-warn' : ''}>
      {formatBytes(usage.freeBytes)} free on {usage.drive}
    </span>
  )
}

/** How full the server's drive is, under the free space. */
export function DriveBar({ server }: { server: ServerView }) {
  const usage = useDiskUsage(server.id)
  if (!usage || usage.totalBytes <= 0) return null
  return (
    <Bar label={`Space used on ${usage.drive}`} ratio={1 - usage.freeBytes / usage.totalBytes} />
  )
}

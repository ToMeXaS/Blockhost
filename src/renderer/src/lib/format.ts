import type {
  BackupList,
  ServerStatus,
  ServerType,
  ServerView,
  WorldDimension
} from '../../../shared/types'

export const STATUS_LABEL: Record<ServerStatus, string> = {
  stopped: 'Stopped',
  starting: 'Starting…',
  running: 'Running',
  stopping: 'Stopping…',
  crashed: 'Crashed'
}

/** The colour of the small square next to a server's state, which is always written out too. */
export const STATUS_DOT: Record<ServerStatus, string> = {
  stopped: 'bg-off',
  starting: 'bg-warn animate-pulse',
  running: 'bg-ok-text',
  stopping: 'bg-warn animate-pulse',
  crashed: 'bg-off'
}

type ServerState = Pick<ServerView, 'status' | 'installState'>

/** The status dot for a server: its install state until installed, then its run status. */
export function serverDot(server: ServerState): string {
  if (server.installState === 'installing') return 'bg-warn animate-pulse'
  if (server.installState === 'failed') return 'bg-off'
  return STATUS_DOT[server.status]
}

/** A server's state in words, matching `serverDot`. */
export function serverStatusText(server: ServerState): string {
  if (server.installState === 'installing') return 'Installing…'
  if (server.installState === 'failed') return 'Install failed'
  return STATUS_LABEL[server.status]
}

/** The sidebar's line under a server's name: who is on while it runs, otherwise its state. */
export function serverLine(server: ServerState, online: number | undefined): string {
  if (server.installState !== 'ready' || server.status !== 'running' || online === undefined)
    return serverStatusText(server)
  if (online === 0) return 'No one online'
  return `${online} ${online === 1 ? 'player' : 'players'} online`
}

export const TYPE_BLURB: Record<ServerType, string> = {
  vanilla: 'The official server from Mojang. No plugins or mods.',
  paper: 'Fast and stable. Pick this if you’re not sure.',
  purpur: 'Paper with extra gameplay options.',
  fabric: 'Light and quick to update.',
  forge: 'For older modpacks.',
  neoforge: 'Used by most new big mods.'
}

export function formatRam(mb: number): string {
  return mb % 1024 === 0 ? `${mb / 1024} GB` : `${(mb / 1024).toFixed(1)} GB`
}

/** "512 B", "2 KB", "1.8 GB", "212 GB": one decimal below 10, whole numbers above. */
export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const text =
    value < 10 && unit > 0 ? value.toFixed(1).replace(/\.0$/, '') : String(Math.round(value))
  return `${text} ${units[unit]}`
}

/** "12,345": a count with thousands separators. */
export const formatCount = (n: number): string => n.toLocaleString('en-US')

/** How full a bar is: warn above 90%, over at 100%. */
export function fillLevel(ratio: number): 'ok' | 'warn' | 'over' {
  if (ratio >= 1) return 'over'
  return ratio > 0.9 ? 'warn' : 'ok'
}

/** A quarter of system RAM, rounded to 512 MB, between 1 GB and 8 GB. */
export function defaultRamMb(totalMb: number): number {
  const quarter = Math.round((totalMb * 0.25) / 512) * 512
  return Math.min(8192, Math.max(1024, quarter))
}

/** Leaves 2 GB for Windows, capped at 32 GB. */
export function maxRamMb(totalMb: number): number {
  return Math.max(1024, Math.min(32768, Math.floor((totalMb - 2048) / 512) * 512))
}

/** "45s", "2m 5s", "1h 2m", "1d 1h". */
export function formatUptime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const days = Math.floor(total / 86_400)
  const hours = Math.floor((total % 86_400) / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  if (minutes > 0) return `${minutes}m ${seconds}s`
  return `${seconds}s`
}

/** How long a player has been online: "<1m", "48m", "2h 41m", "1d 3h". */
export function formatSession(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000)
  if (minutes < 1) return '<1m'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

export const DIMENSION_LABEL: Record<WorldDimension, string> = {
  overworld: 'Overworld',
  nether: 'Nether',
  end: 'The End'
}

const DIMENSION_IDS: Record<string, WorldDimension> = {
  'minecraft:overworld': 'overworld',
  'minecraft:the_nether': 'nether',
  'minecraft:the_end': 'end'
}

/** The vanilla dimension a dimension id refers to; null for modded dimensions. */
export function dimensionOf(id: string | undefined): WorldDimension | null {
  return (id && DIMENSION_IDS[id]) || null
}

/** The address players use: the playit address when shared, otherwise localhost. */
export function serverAddress(server: Pick<ServerView, 'port' | 'tunnel'>): string {
  const tunnel = server.tunnel
  return tunnel?.enabled && tunnel.address ? tunnel.address : `localhost:${server.port}`
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function formatAgo(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

/** "Today, 16:21", "Yesterday, 9:04", "Dec 20, 10:20", with the year once it's another one. */
export function dayTime(iso: string, nowMs: number): string {
  const date = new Date(iso)
  const now = new Date(nowMs)
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const daysAgo = (days: number): string =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toDateString()
  if (date.toDateString() === daysAgo(0)) return `Today, ${time}`
  if (date.toDateString() === daysAgo(1)) return `Yesterday, ${time}`
  const day = date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' })
  })
  return `${day}, ${time}`
}

const HOUR_MS = 3_600_000

/** The sidebar's one-line backup status: the next automatic one, else the last one. */
export function backupHint(
  list: BackupList,
  intervalHours: number | null,
  running: boolean,
  nowMs: number
): { text: string; warn: boolean } {
  if (list.lastAutoFailure) return { text: 'Last automatic backup failed', warn: true }
  if (intervalHours && running) {
    const lastAuto = list.items.find((b) => b.kind === 'auto')
    const dueIn = lastAuto ? Date.parse(lastAuto.createdAt) + intervalHours * HOUR_MS - nowMs : 0
    return {
      text: dueIn < 60_000 ? 'Next backup soon' : `Next backup in ${formatSession(dueIn)}`,
      warn: false
    }
  }
  const last = list.items[0]
  return {
    text: last ? `Last backup ${formatAgo(nowMs - Date.parse(last.createdAt))}` : 'No backups yet',
    warn: false
  }
}

/** The header's "Running for …": "12 min", "3 h 12 min", "2 d 4 h". */
export function runningFor(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000)
  if (minutes < 1) return 'less than a minute'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ${minutes % 60} min`
  return `${Math.floor(hours / 24)} d ${hours % 24} h`
}

/** The next local occurrence of a 'HH:MM' time: today if still ahead, else tomorrow. */
export function nextRestart(time: string, now: Date): Date {
  const [h, m] = time.split(':').map(Number)
  const due = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0)
  if (due.getTime() <= now.getTime()) due.setDate(due.getDate() + 1)
  return due
}

export const RESTART_COUNTDOWN_MS = 5 * 60_000

/** "restarts at 04:00", or "restarting in 3:12" within the last 5 minutes. */
export function restartLabel(due: Date, now: Date): string {
  const left = due.getTime() - now.getTime()
  if (left > RESTART_COUNTDOWN_MS) {
    const pad = (n: number): string => String(n).padStart(2, '0')
    return `restarts at ${pad(due.getHours())}:${pad(due.getMinutes())}`
  }
  const total = Math.max(0, Math.ceil(left / 1000))
  return `restarting in ${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

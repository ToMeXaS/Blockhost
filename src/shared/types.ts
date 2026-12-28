export const SERVER_TYPES = ['vanilla', 'paper', 'purpur', 'fabric', 'forge', 'neoforge'] as const
export type ServerType = (typeof SERVER_TYPES)[number]

export const SERVER_TYPE_LABELS: Record<ServerType, string> = {
  vanilla: 'Vanilla',
  paper: 'Paper',
  purpur: 'Purpur',
  fabric: 'Fabric',
  forge: 'Forge',
  neoforge: 'NeoForge'
}

/** Server types whose provider offers a build picker. */
export const TYPES_WITH_BUILDS: readonly ServerType[] = ['paper', 'purpur']

export interface VersionInfo {
  id: string
  stable: boolean
}

/** Arguments placed after the JVM memory/extra args and before `nogui`. */
export interface LaunchSpec {
  args: string[]
}

export interface ImportInspection {
  dir: string
  /** Folder base name, sanitized to name characters, max 48. */
  name: string
  type: ServerType | null
  mcVersion: string | null
  /** server-port or 25565. */
  port: number
  eulaAccepted: boolean
  launch: LaunchSpec | null
  /** Things the user should double-check before importing. */
  warnings: string[]
}

export type InstallState = 'installing' | 'ready' | 'failed'
export type ServerStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed'

export interface ServerRecord {
  id: string
  name: string
  type: ServerType
  mcVersion: string
  build?: string
  dir: string
  ramMb: number
  /** Soft cap on the server folder's size; starting is refused at or above it. */
  diskLimitMb?: number
  port: number
  javaPath?: string
  jvmArgs: string[]
  launch?: LaunchSpec
  installState: InstallState
  createdAt: string
  tunnel?: ServerTunnel
  /** Absent means automatic backups are off and the last 10 are kept. */
  backup?: BackupSettings
  /** Restart automatically after a crash. Absent means on. */
  autoRestart?: boolean
  /** Start this server when Blockhost opens. Absent means off. */
  startOnLaunch?: boolean
  /** Restart every day at a local 24 h `HH:MM`. Absent means off. */
  dailyRestart?: { time: string }
  /** Use the optimized JVM flags preset. Absent means off. */
  optimizedFlags?: boolean
  /** Ask before stopping or restarting. Absent means on. */
  confirmStop?: boolean
  /** Let other programs on this PC control it, with the `blockhost` command. Absent means off. */
  allowControl?: boolean
  /** Registered from an existing folder instead of installed by Blockhost. */
  imported?: boolean
  /** Open the port on the router with UPnP while running. Absent means off. */
  upnp?: boolean
}

export const autoRestartEnabled = (rec: Pick<ServerRecord, 'autoRestart'>): boolean =>
  rec.autoRestart !== false

export const confirmStopEnabled = (rec: Pick<ServerRecord, 'confirmStop'>): boolean =>
  rec.confirmStop !== false

export interface ServerView extends ServerRecord {
  status: ServerStatus
  /** Epoch ms when the server became running; only set while it is. */
  runningSince?: number
}

export interface CreateServerInput {
  name: string
  type: ServerType
  mcVersion: string
  build?: string
  dir: string
  ramMb: number
  port: number
  eulaAccepted: boolean
}

export interface ImportServerInput {
  dir: string
  name: string
  type: ServerType
  mcVersion: string
  ramMb: number
  eulaAccepted: boolean
}

export interface ServerPatch {
  name?: string
  ramMb?: number
  port?: number
  /** `null` removes the limit. */
  diskLimitMb?: number | null
  /** `null` switches back to the automatically managed Java. */
  javaPath?: string | null
  jvmArgs?: string[]
  autoRestart?: boolean
  startOnLaunch?: boolean
  /** `null` turns the daily restart off. */
  dailyRestart?: { time: string } | null
  optimizedFlags?: boolean
  confirmStop?: boolean
  allowControl?: boolean
  upnp?: boolean
  backup?: BackupSettings
}

/** What a server's version can be changed to. */
export interface UpgradeOptions {
  /** Newer Minecraft versions, newest first. */
  versions: VersionInfo[]
  /** Set when the version it is on can be refreshed, naming the new build where known. */
  refresh: { build?: string } | null
}

/**
 * How an installed plugin or mod fits another version: works as it is, has an update that
 * does, only has a beta that does (while betas are off), has nothing for it, or can't be checked.
 */
export type ContentFitness = 'ready' | 'update' | 'beta' | 'none' | 'unknown'

export interface ContentFit {
  fileName: string
  title: string
  fit: ContentFitness
}

export interface UpgradeInput {
  mcVersion: string
  updatePlugins: boolean
  /** File names of plugins to turn off because they have nothing for the new version. */
  disable: string[]
}

export type UpgradeStep = 'java' | 'download' | 'backup' | 'files' | 'plugins'

export interface UpgradeProgress {
  serverId: string
  step: UpgradeStep
  message: string
  percent?: number
}

export interface UpgradeResult {
  /** The backup made just before the change. */
  backupFile: string
  plugins: ContentUpdateAllResult
}

export interface UpdateResult {
  server: ServerView
  warning?: string
}

export type InstallStep = 'java' | 'server' | 'installer' | 'config' | 'done' | 'error'

export interface InstallProgress {
  serverId: string
  step: InstallStep
  message: string
  percent?: number
}

export interface AutoRestartEvent {
  serverId: string
  /** Epoch ms of the pending restart, or null when none is pending. */
  restartAt: number | null
  attempt: number
  gaveUp?: boolean
  error?: string
}

export interface ServerStatusEvent {
  serverId: string
  status: ServerStatus
}

export interface ServerLogEvent {
  serverId: string
  lines: string[]
}

export interface PropertyEntry {
  key: string
  value: string
}

/** YAML config files Blockhost can edit, in display order. Paths live in the main process. */
export const CONFIG_FILE_IDS = [
  'bukkit',
  'spigot',
  'commands',
  'help',
  'permissions',
  'paper-legacy',
  'paper-global',
  'paper-world-defaults',
  'purpur',
  'pufferfish'
] as const
export type ConfigFileId = (typeof CONFIG_FILE_IDS)[number]

export interface ConfigFileInfo {
  id: ConfigFileId
  label: string
  /** Path relative to the server folder, for display. */
  path: string
}

export type ConfigValue = boolean | number | string | string[]
export type ConfigNodeKind = 'bool' | 'number' | 'string' | 'list' | 'map' | 'complex'

/** One key of a YAML file. `map` nodes carry no value; `complex` values are their YAML text. */
export interface ConfigNode {
  path: string[]
  kind: ConfigNodeKind
  value?: ConfigValue
  /** Original text of a number, so the editor can tell 1.0 from 1. */
  source?: string
  comment?: string
}

export interface ConfigFileContent {
  id: ConfigFileId
  text: string
  nodes: ConfigNode[]
  /** Set when the file is not valid YAML; `nodes` is then empty. */
  error?: string
}

export interface ConfigEdit {
  path: string[]
  value: ConfigValue
}

export type ConfigFileChange =
  { mode: 'values'; edits: ConfigEdit[] } | { mode: 'raw'; text: string }

export interface SystemInfo {
  totalRamMb: number
  defaultServersDir: string
}

export interface NetInfo {
  lanIps: string[]
  publicIp: string | null
  port: number
}

export interface ApiError {
  code: string
  message: string
  details?: Record<string, unknown>
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: ApiError }

/** App-wide choices shown in the sidebar's options menu. */
export interface AppPreferences {
  /** Closing the window while a server is up hides Blockhost to the tray. */
  keepRunning: boolean
  openAtLogin: boolean
  /** False in dev builds, which must not add themselves to Windows startup. */
  canOpenAtLogin: boolean
}

export type UpdateState = 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error'

export interface UpdateStatus {
  state: UpdateState
  currentVersion: string
  /** False in dev builds, where nothing can be checked or installed. */
  enabled: boolean
  /** Check, download and install in the background. */
  auto: boolean
  /** Version being downloaded / ready to install. */
  version?: string
  percent?: number
  message?: string
}

/** Minecraft Java usernames: 3–16 letters, digits or underscores. */
export const PLAYER_NAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/

/** Who is on a running server, for the dashboard's Online players card. */
export interface OnlinePlayers {
  /** Empty unless the server is running. */
  online: string[]
  /** Online player name → epoch ms they joined (or were first seen). */
  onlineSince: Record<string, number>
  /** Online player name → dimension id (e.g. "minecraft:the_nether"), once known. */
  dimensions: Record<string, string>
  /** Names in ops.json, so the card can mark operators. */
  ops: string[]
}

export type WorldDimension = 'overworld' | 'nether' | 'end'

export interface WorldInfo {
  dimension: WorldDimension
  /** Where it lives, relative to the server folder: "world", "world_nether" or "world/DIM-1". */
  folder: string
  bytes: number
  /** Generated chunks, from the region files' location tables. */
  chunks: number
}

export interface PlayersChangedEvent {
  serverId: string
}

export interface ServerTunnel {
  enabled: boolean
  tunnelId?: string
  address?: string
}

export type TunnelState = 'off' | 'downloading' | 'connecting' | 'online' | 'needs-setup' | 'error'

export interface TunnelStatus {
  serverId: string
  state: TunnelState
  /** Public address, kept from the last time playit reported it. */
  address?: string
  /** Where the tunnel must point, e.g. 127.0.0.1:25565. */
  localAddress: string
  message?: string
  percent?: number
}

/** `waiting`: UPnP is on but the server isn't running. */
export type UpnpState = 'off' | 'waiting' | 'opening' | 'open' | 'no-router' | 'cgnat' | 'error'

export interface UpnpStatus {
  serverId: string
  state: UpnpState
  /** Public `ip:port` while open. */
  address?: string
  message?: string
}

export interface PlayitAccountStatus {
  linked: boolean
}

export type ContentLabel = 'Mods' | 'Plugins'

/** Which content tab a server type gets (null = none). */
export const CONTENT_LABELS: Record<ServerType, ContentLabel | null> = {
  vanilla: null,
  paper: 'Plugins',
  purpur: 'Plugins',
  fabric: 'Mods',
  forge: 'Mods',
  neoforge: 'Mods'
}

export const CONTENT_SOURCES = ['modrinth', 'hangar', 'spigot'] as const
export type ContentSource = (typeof CONTENT_SOURCES)[number]

export const CONTENT_SOURCE_LABELS: Record<ContentSource, string> = {
  modrinth: 'Modrinth',
  hangar: 'Hangar',
  spigot: 'SpigotMC'
}

export type ContentChannel = 'release' | 'beta' | 'alpha'

export const CONTENT_SORTS = ['relevance', 'downloads', 'updated', 'newest'] as const
export type ContentSort = (typeof CONTENT_SORTS)[number]

export const CONTENT_CATEGORIES = [
  'optimization',
  'admin',
  'economy',
  'worldgen',
  'gameplay',
  'chat',
  'protection',
  'utility',
  'library'
] as const
export type ContentCategory = (typeof CONTENT_CATEGORIES)[number]

export const CONTENT_CATEGORY_LABELS: Record<ContentCategory, string> = {
  optimization: 'Optimization',
  admin: 'Admin & moderation',
  economy: 'Economy',
  worldgen: 'World generation',
  gameplay: 'Gameplay',
  chat: 'Chat',
  protection: 'Protection',
  utility: 'Utility',
  library: 'Library'
}

/** Per-source paging position; `done` (or absent) means the source is exhausted. */
export type ContentCursor = Partial<Record<ContentSource, number | 'done'>>

export interface ContentSourceStatus {
  source: ContentSource
  status: 'ok' | 'error' | 'skipped'
  total: number
  message?: string
}

export type ContentLinkKind = 'page' | 'issues' | 'source' | 'wiki' | 'discord' | 'other'

export interface ContentRef {
  source: ContentSource
  projectId: string
}

export interface ContentSearchRequest {
  text: string
  sources: ContentSource[]
  category: ContentCategory | null
  sort: ContentSort
  cursor: ContentCursor | null
}

export interface ContentSearchHit extends ContentRef {
  slug: string
  title: string
  author: string | null
  description: string
  iconUrl: string | null
  downloads: number
  updatedAt: string | null
  untestedOnVersion: boolean
  installed: boolean
}

export interface ContentSearchResult {
  hits: ContentSearchHit[]
  sources: ContentSourceStatus[]
  cursor: ContentCursor | null
}

export interface ContentProjectView extends ContentRef {
  slug: string
  title: string
  author: string | null
  summary: string
  iconUrl: string | null
  downloads: number
  updatedAt: string | null
  license: string | null
  description: { format: 'markdown' | 'html'; body: string }
  gallery: { url: string; title: string | null }[]
  links: { kind: ContentLinkKind; url: string }[]
  pageUrl: string
  installed: { fileName: string; versionId: string; versionNumber: string } | null
}

export interface ContentVersionView {
  id: string
  versionNumber: string
  channel: ContentChannel
  publishedAt: string | null
  mcVersions: string[]
  compatible: boolean
  downloadable: boolean
  externalUrl: string | null
}

export interface ContentPlanView {
  install: { title: string; versionNumber: string; asDependency: boolean }[]
  manual: { title: string; externalUrl: string | null }[]
  optional: string[]
}

export interface InstalledContent {
  /** Without the ".disabled" suffix. */
  fileName: string
  title: string
  versionNumber: string | null
  source: ContentSource | 'manual'
  projectId?: string
  iconUrl: string | null
  disabled: boolean
  isDependency: boolean
  installedAt: string | null
  update?: { versionId: string; versionNumber: string }
  /** Titles of installed content that pulled this in as a dependency. */
  neededBy: string[]
}

export interface InstalledContentList {
  items: InstalledContent[]
  /** Sources that could not be reached; their items lack identification/update info. */
  offline: ContentSource[]
  includeBeta: boolean
}

export interface ContentInstallResult {
  installed: { title: string; versionNumber: string; asDependency: boolean }[]
  restartNeeded: boolean
}

export interface ContentUpdateAllResult {
  updated: { title: string; from: string; to: string }[]
  failed: { title: string; message: string }[]
}

export interface ContentOrphan {
  fileName: string
  title: string
}

/** One performance reading for a running server. `null` means "no reading". */
export interface StatsPoint {
  at: number
  /** Percent of the whole machine's CPU, 0–100. */
  cpu: number | null
  /** Memory in use by the Java process (working set). */
  memBytes: number | null
  tps: number | null
  /** Players online at that moment. */
  players: number
}

export interface StatsSnapshot {
  points: StatsPoint[]
  allocatedMb: number
  cores: number
  tpsSupported: boolean
  samplerAvailable: boolean
}

export interface DiskUsage {
  /** Size of the server's folder. */
  serverBytes: number
  freeBytes: number
  totalBytes: number
  /** "C:" on Windows, "/" elsewhere. */
  drive: string
  /** Total size of this server's backups; absent when unknown. */
  backupsBytes?: number
}

export interface StatsSampleEvent {
  serverId: string
  point: StatsPoint
  samplerAvailable: boolean
}

export type BackupKind = 'manual' | 'auto' | 'pre-restore' | 'pre-update'

/** Hours between automatic backups that the UI offers. */
export const BACKUP_INTERVALS = [1, 3, 6, 12, 24] as const

export interface BackupSettings {
  /** `null` turns automatic backups off. */
  intervalHours: number | null
  /** How many automatic backups to keep; manual ones are never pruned. */
  keep: number
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { intervalHours: null, keep: 10 }

export interface BackupInfo {
  /** File name inside the server's backup folder. */
  file: string
  kind: BackupKind
  createdAt: string
  bytes: number
}

export interface BackupFailure {
  at: string
  message: string
}

export interface BackupList {
  items: BackupInfo[]
  /** The last automatic backup's error, cleared by the next successful one. */
  lastAutoFailure: BackupFailure | null
}

export type BackupServerMeta = Pick<
  ServerRecord,
  'name' | 'type' | 'mcVersion' | 'build' | 'ramMb' | 'jvmArgs' | 'launch' | 'port'
>

/** Stored as blockhost-backup.json inside every zip Blockhost makes. */
export interface BackupMeta {
  version: 1
  createdAt: string
  kind: BackupKind
  server: BackupServerMeta
  /** Databases dumped into `databases/<name>.sql`. */
  databases?: string[]
}

export interface BackupProgress {
  serverId: string
  op: 'backup' | 'restore'
  percent: number
}

export interface BackupsChangedEvent {
  serverId: string
}

export interface RestoreAsNewInput {
  name: string
  dir: string
  port: number
}

export interface BackupLocation {
  dir: string
  isDefault: boolean
}

export interface DatabaseInfo {
  id: string
  serverId: string
  name: string
  user: string
  createdAt: string
}

export type DbEngineState =
  'not-installed' | 'installing' | 'stopped' | 'starting' | 'running' | 'stopping' | 'error'

export interface DbEngineStatus {
  state: DbEngineState
  port?: number
  message?: string
  progress?: number
}

export interface DbConnectionInfo {
  host: '127.0.0.1'
  /** Null until the engine has picked a port. */
  port: number | null
  database: string
  user: string
  jdbcUrl: string | null
}

export interface DbTableInfo {
  name: string
  rows: number
  bytes: number
}

export interface DbColumnInfo {
  name: string
  /** Full column type, e.g. `varchar(36)`, `int(11) unsigned`. */
  type: string
  nullable: boolean
  /** As reported by information_schema (string literals arrive quoted); null when none. */
  default: string | null
  /** e.g. `auto_increment`, `on update current_timestamp()` */
  extra: string
  comment: string
  /** Part of the row key used for editing. */
  key: boolean
  /** binary/varbinary/*blob — shown as `(binary, N bytes)`, never editable. */
  binary: boolean
}
export interface DbCell {
  v: string | null
  truncated?: true
}
export interface DbRowsQuery {
  offset: number
  limit: 25 | 50 | 100 | 250
  sort?: { column: string; dir: 'asc' | 'desc' }
  search?: { term: string; column?: string }
}
export interface DbIndexInfo {
  name: string
  columns: string[]
  unique: boolean
}
export interface DbForeignKeyInfo {
  name: string
  columns: string[]
  refTable: string
  refColumns: string[]
  onUpdate: string
  onDelete: string
}
export interface DbStructure {
  columns: DbColumnInfo[]
  indexes: DbIndexInfo[]
  foreignKeys: DbForeignKeyInfo[]
  engine: string | null
  collation: string | null
  rows: number
  bytes: number
}
export type DbQueryResult =
  | { kind: 'rows'; columns: string[]; rows: DbCell[][]; truncated: boolean }
  | { kind: 'ok'; affected: number; insertId: number }
export interface DbApplyResult {
  applied: number
}

export interface DbRowsPage {
  columns: DbColumnInfo[]
  rows: DbCell[][]
  /** Column names making up the row key, or null when the table has no usable key (read-only). */
  keyColumns: string[] | null
  total: number
  offset: number
  limit: number
}

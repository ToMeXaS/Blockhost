import type { DbChange } from '../../../shared/dbChanges'
import type { Bridge, EventChannel, EventPayloads, InvokeChannel } from '../../../shared/api'
import type {
  ApiError,
  AppPreferences,
  AutoRestartEvent,
  BackupInfo,
  BackupList,
  BackupLocation,
  BackupMeta,
  ConfigFileChange,
  ConfigFileContent,
  ConfigFileId,
  ConfigFileInfo,
  ContentFit,
  ContentInstallResult,
  ContentOrphan,
  ContentPlanView,
  ContentProjectView,
  ContentRef,
  ContentSearchRequest,
  ContentSearchResult,
  ContentSource,
  ContentUpdateAllResult,
  ContentVersionView,
  CreateServerInput,
  DatabaseInfo,
  DbConnectionInfo,
  DbEngineStatus,
  DbApplyResult,
  DbQueryResult,
  DbRowsPage,
  DbStructure,
  DbRowsQuery,
  DbTableInfo,
  ImportInspection,
  ImportServerInput,
  DiskUsage,
  InstalledContentList,
  NetInfo,
  OnlinePlayers,
  PlayitAccountStatus,
  PropertyEntry,
  RestoreAsNewInput,
  ServerRecord,
  ServerPatch,
  ServerType,
  ServerView,
  StatsSnapshot,
  SystemInfo,
  TunnelStatus,
  UpdateResult,
  UpdateStatus,
  UpgradeInput,
  UpgradeOptions,
  UpgradeResult,
  UpnpStatus,
  VersionInfo,
  WorldInfo
} from '../../../shared/types'

export class ApiCallError extends Error {
  readonly code: string
  readonly details?: Record<string, unknown>

  constructor(error: ApiError) {
    super(error.message)
    this.name = 'ApiCallError'
    this.code = error.code
    this.details = error.details
  }
}

const bridge: Bridge = window.blockhost

async function call<T>(channel: InvokeChannel, ...args: unknown[]): Promise<T> {
  const result = await bridge.invoke(channel, ...args)
  if (!result.ok) throw new ApiCallError(result.error)
  return result.data as T
}

export const api = {
  listVersions: (type: ServerType) => call<VersionInfo[]>('providers:listVersions', type),
  listBuilds: (type: ServerType, version: string) =>
    call<VersionInfo[]>('providers:listBuilds', type, version),

  listServers: () => call<ServerView[]>('servers:list'),
  createServer: (input: CreateServerInput) => call<ServerView>('servers:create', input),
  pickImportDir: () => call<ImportInspection | null>('servers:pickImportDir'),
  importServer: (input: ImportServerInput) => call<ServerView>('servers:import', input),
  retryInstall: (id: string) => call<ServerView>('servers:retryInstall', id),
  updateServer: (id: string, patch: ServerPatch) => call<UpdateResult>('servers:update', id, patch),
  upgradeOptions: (id: string) => call<UpgradeOptions>('servers:upgradeOptions', id),
  upgradeServer: (id: string, input: UpgradeInput) =>
    call<UpgradeResult>('servers:upgrade', id, input),
  contentFits: (id: string, mcVersion: string) => call<ContentFit[]>('content:fits', id, mcVersion),
  removeServer: (id: string, keepFiles: boolean, deleteBackups = false, deleteDatabases = false) =>
    call<void>('servers:remove', id, keepFiles, deleteBackups, deleteDatabases),
  start: (id: string) => call<void>('servers:start', id),
  stop: (id: string) => call<void>('servers:stop', id),
  restart: (id: string) => call<void>('servers:restart', id),
  kill: (id: string) => call<void>('servers:kill', id),
  sendCommand: (id: string, command: string) => call<void>('servers:sendCommand', id, command),
  getLog: (id: string) => call<string[]>('servers:getLog', id),
  getInstallLog: (id: string) => call<string[]>('servers:getInstallLog', id),
  readProperties: (id: string) => call<PropertyEntry[]>('servers:readProperties', id),
  writeProperties: (id: string, entries: PropertyEntry[]) =>
    call<void>('servers:writeProperties', id, entries),
  listConfigFiles: (id: string) => call<ConfigFileInfo[]>('servers:listConfigFiles', id),
  readConfigFile: (id: string, fileId: ConfigFileId) =>
    call<ConfigFileContent>('servers:readConfigFile', id, fileId),
  writeConfigFile: (id: string, fileId: ConfigFileId, change: ConfigFileChange) =>
    call<void>('servers:writeConfigFile', id, fileId, change),
  openFolder: (id: string) => call<void>('servers:openFolder', id),
  getIcon: (id: string) => call<string | null>('servers:getIcon', id),
  setIcon: (id: string, base64: string | null) => call<void>('servers:setIcon', id, base64),
  getPlayers: (id: string) => call<OnlinePlayers>('players:get', id),
  autoRestartState: (id: string) => call<AutoRestartEvent>('servers:autoRestartState', id),
  cancelAutoRestart: (id: string) => call<void>('servers:cancelAutoRestart', id),
  kickPlayer: (id: string, name: string) => call<OnlinePlayers>('players:kick', id, name),
  statsGet: (id: string) => call<StatsSnapshot>('stats:get', id),
  diskGet: (id: string) => call<DiskUsage>('disk:get', id),
  worldsGet: (id: string) => call<WorldInfo[]>('worlds:get', id),
  backupsList: (id: string) => call<BackupList>('backups:list', id),
  backupsCreate: (id: string) => call<BackupInfo>('backups:create', id),
  backupsRestore: (id: string, file: string) => call<void>('backups:restore', id, file),
  backupsRestoreAsNew: (id: string, file: string, input: RestoreAsNewInput) =>
    call<ServerRecord>('backups:restoreAsNew', id, file, input),
  backupsDelete: (id: string, file: string) => call<void>('backups:delete', id, file),
  backupsReveal: (id: string, file: string) => call<void>('backups:reveal', id, file),
  backupsOpenFolder: (id: string) => call<void>('backups:openFolder', id),
  backupsMeta: (id: string, file: string) => call<BackupMeta | null>('backups:meta', id, file),
  backupsLocation: () => call<BackupLocation>('backups:location'),
  backupsPickLocation: () => call<BackupLocation>('backups:pickLocation'),
  backupsResetLocation: () => call<BackupLocation>('backups:resetLocation'),

  tunnelAccount: () => call<PlayitAccountStatus>('tunnel:account'),
  tunnelLink: () => call<void>('tunnel:link'),
  tunnelCancelLink: () => call<void>('tunnel:cancelLink'),
  tunnelUnlink: () => call<void>('tunnel:unlink'),
  tunnelSetShared: (id: string, enabled: boolean) =>
    call<TunnelStatus>('tunnel:setShared', id, enabled),
  tunnelStatus: (id: string) => call<TunnelStatus>('tunnel:status', id),
  tunnelRetry: (id: string) => call<TunnelStatus>('tunnel:retry', id),

  upnpStatus: (id: string) => call<UpnpStatus>('upnp:status', id),
  upnpSetEnabled: (id: string, on: boolean) => call<UpnpStatus>('upnp:setEnabled', id, on),
  upnpRetry: (id: string) => call<UpnpStatus>('upnp:retry', id),

  contentSources: (id: string) =>
    call<{ source: ContentSource; label: string }[]>('content:sources', id),
  contentSearch: (id: string, req: ContentSearchRequest) =>
    call<ContentSearchResult>('content:search', id, req),
  contentProject: (id: string, ref: ContentRef) =>
    call<ContentProjectView>('content:project', id, ref),
  contentVersions: (id: string, ref: ContentRef, all: boolean) =>
    call<ContentVersionView[]>('content:versions', id, ref, all),
  contentPlan: (id: string, ref: ContentRef, versionId?: string) =>
    call<ContentPlanView>('content:plan', id, ref, versionId),
  contentInstalled: (id: string) => call<InstalledContentList>('content:installed', id),
  contentInstall: (id: string, ref: ContentRef, versionId?: string) =>
    call<ContentInstallResult>('content:install', id, ref, versionId),
  contentUpdate: (id: string, fileName: string) =>
    call<ContentInstallResult>('content:update', id, fileName),
  contentRemove: (id: string, fileName: string, removeOrphans = false) =>
    call<void>('content:remove', id, fileName, { removeOrphans }),
  contentSetEnabled: (id: string, fileName: string, enabled: boolean) =>
    call<void>('content:setEnabled', id, fileName, enabled),
  contentUpdateAll: (id: string) => call<ContentUpdateAllResult>('content:updateAll', id),
  contentOrphans: (id: string, fileName: string) =>
    call<ContentOrphan[]>('content:orphans', id, fileName),
  contentSetIncludeBeta: (id: string, value: boolean) =>
    call<void>('content:setIncludeBeta', id, value),

  dbStatus: () => call<DbEngineStatus>('db:status'),
  dbRetry: () => call<DbEngineStatus>('db:retry'),
  dbList: (id: string) => call<DatabaseInfo[]>('db:list', id),
  dbReorder: (serverId: string, ids: string[]) => call<void>('db:reorder', serverId, ids),
  dbCreate: (id: string, suffix: string) => call<DatabaseInfo>('db:create', id, suffix),
  dbRevealPassword: (dbId: string) => call<string>('db:revealPassword', dbId),
  dbResetPassword: (dbId: string) => call<void>('db:resetPassword', dbId),
  dbDelete: (dbId: string) => call<void>('db:delete', dbId),
  dbTables: (dbId: string) => call<DbTableInfo[]>('db:tables', dbId),
  dbRows: (dbId: string, table: string, query: DbRowsQuery) =>
    call<DbRowsPage>('db:rows', dbId, table, query),
  dbCell: (dbId: string, table: string, key: Record<string, string>, column: string) =>
    call<string | null>('db:cell', dbId, table, key, column),
  dbStructure: (dbId: string, table: string) => call<DbStructure>('db:structure', dbId, table),
  dbApply: (dbId: string, table: string, changes: DbChange[]) =>
    call<DbApplyResult>('db:apply', dbId, table, changes),
  dbQuery: (dbId: string, sql: string) => call<DbQueryResult>('db:query', dbId, sql),
  dbConnection: (dbId: string) => call<DbConnectionInfo>('db:connection', dbId),

  installJava: (major: number) => call<void>('java:install', major),
  systemInfo: () => call<SystemInfo>('system:info'),
  netInfo: (port: number) => call<NetInfo>('system:netInfo', port),
  lanIps: () => call<string[]>('system:lanIps'),
  checkPort: (port: number) => call<boolean>('system:checkPort', port),
  pickFolder: () => call<string | null>('system:pickFolder'),
  pickJava: () => call<string | null>('system:pickJava'),
  openExternal: (url: string) => call<void>('system:openExternal', url),

  getPreferences: () => call<AppPreferences>('app:getPreferences'),
  setKeepRunning: (on: boolean) => call<AppPreferences>('app:setKeepRunning', on),
  setOpenAtLogin: (on: boolean) => call<AppPreferences>('app:setOpenAtLogin', on),
  getUpdateStatus: () => call<UpdateStatus>('update:getStatus'),
  installUpdate: () => call<void>('update:install'),
  checkForUpdates: () => call<UpdateStatus>('update:check'),
  downloadUpdate: () => call<void>('update:download'),
  setAutoUpdate: (on: boolean) => call<void>('update:setAuto', on),

  on: <C extends EventChannel>(channel: C, listener: (payload: EventPayloads[C]) => void) =>
    bridge.on(channel, listener)
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

import type {
  AutoRestartEvent,
  BackupProgress,
  BackupsChangedEvent,
  DbEngineStatus,
  InstallProgress,
  PlayersChangedEvent,
  Result,
  ServerLogEvent,
  ServerStatusEvent,
  StatsSampleEvent,
  TunnelStatus,
  UpdateStatus,
  UpgradeProgress,
  UpnpStatus
} from './types'

export const INVOKE_CHANNELS = [
  'providers:listVersions',
  'providers:listBuilds',
  'servers:list',
  'servers:create',
  'servers:pickImportDir',
  'servers:import',
  'servers:retryInstall',
  'servers:upgradeOptions',
  'servers:upgrade',
  'servers:update',
  'servers:remove',
  'servers:start',
  'servers:stop',
  'servers:restart',
  'servers:kill',
  'servers:autoRestartState',
  'servers:cancelAutoRestart',
  'servers:sendCommand',
  'servers:getLog',
  'servers:getInstallLog',
  'servers:readProperties',
  'servers:writeProperties',
  'servers:listConfigFiles',
  'servers:readConfigFile',
  'servers:writeConfigFile',
  'servers:openFolder',
  'servers:getIcon',
  'servers:setIcon',
  'players:get',
  'players:kick',
  'stats:get',
  'disk:get',
  'worlds:get',
  'backups:list',
  'backups:create',
  'backups:restore',
  'backups:restoreAsNew',
  'backups:delete',
  'backups:reveal',
  'backups:openFolder',
  'backups:meta',
  'backups:location',
  'backups:pickLocation',
  'backups:resetLocation',
  'tunnel:account',
  'tunnel:link',
  'tunnel:cancelLink',
  'tunnel:unlink',
  'tunnel:setShared',
  'tunnel:status',
  'tunnel:retry',
  'upnp:status',
  'upnp:setEnabled',
  'upnp:retry',
  'content:fits',
  'content:sources',
  'content:search',
  'content:project',
  'content:versions',
  'content:plan',
  'content:installed',
  'content:install',
  'content:update',
  'content:remove',
  'content:setEnabled',
  'content:updateAll',
  'content:orphans',
  'content:setIncludeBeta',
  'db:status',
  'db:retry',
  'db:list',
  'db:reorder',
  'db:create',
  'db:revealPassword',
  'db:resetPassword',
  'db:delete',
  'db:tables',
  'db:rows',
  'db:cell',
  'db:structure',
  'db:apply',
  'db:query',
  'db:connection',
  'java:install',
  'system:info',
  'system:netInfo',
  'system:lanIps',
  'system:checkPort',
  'system:pickFolder',
  'system:pickJava',
  'system:openExternal',
  'app:getPreferences',
  'app:setKeepRunning',
  'app:setOpenAtLogin',
  'update:getStatus',
  'update:install',
  'update:check',
  'update:download',
  'update:setAuto'
] as const
export type InvokeChannel = (typeof INVOKE_CHANNELS)[number]

export const EVENT_CHANNELS = [
  'server:status',
  'server:log',
  'server:autoRestart',
  'server:autoStartFailed',
  'players:changed',
  'stats:sample',
  'upgrade:progress',
  'backup:progress',
  'backups:changed',
  'tunnel:status',
  'upnp:status',
  'install:progress',
  'net:offline',
  'update:status',
  'content:updates',
  'db:status',
  'app:openServer'
] as const
export type EventChannel = (typeof EVENT_CHANNELS)[number]

export interface EventPayloads {
  'server:status': ServerStatusEvent
  'server:log': ServerLogEvent
  'server:autoRestart': AutoRestartEvent
  'server:autoStartFailed': { serverId: string; message: string }
  'players:changed': PlayersChangedEvent
  'stats:sample': StatsSampleEvent
  'upgrade:progress': UpgradeProgress
  'backup:progress': BackupProgress
  'backups:changed': BackupsChangedEvent
  'tunnel:status': TunnelStatus
  'upnp:status': UpnpStatus
  'install:progress': InstallProgress
  'net:offline': { url: string }
  'update:status': UpdateStatus
  'content:updates': { serverId: string; count: number }
  'db:status': DbEngineStatus
  'app:openServer': { serverId: string }
}

/** What the preload script exposes as `window.blockhost`. */
export interface Bridge {
  invoke(channel: InvokeChannel, ...args: unknown[]): Promise<Result<unknown>>
  on<C extends EventChannel>(channel: C, listener: (payload: EventPayloads[C]) => void): () => void
}

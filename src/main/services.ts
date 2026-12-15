import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { EventChannel, EventPayloads } from '../shared/api'
import { autoRestartEnabled, type ServerType } from '../shared/types'
import { BackupScheduler } from './backups/scheduler'
import { BackupService } from './backups/service'
import { JsonCache } from './cache'
import { folderBytes } from './disk/usage'
import { createContentProviders } from './content/providers'
import { ContentService } from './content/service'
import { probeJava } from './java/detect'
import { extractZip } from './java/extract'
import { JavaManager } from './java/manager'
import { JavaResolver } from './java/resolver'
import { runJava } from './java/run'
import { downloadFile } from './net/download'
import { createHttpClient, type HttpClient } from './net/http'
import { publicIp } from './net/ip'
import { isPortFree } from './net/port'
import { createUpnpTransport } from './net/upnp'
import { UpnpService } from './net/upnpService'
import { defaultWatch, PlayerService } from './players/service'
import { createProviders } from './providers'
import type { ServerProvider } from './providers/types'
import { createMojangJavaLookup } from './providers/vanilla'
import { CrashWatcher } from './servers/crashWatcher'
import { RestartScheduler } from './servers/restartScheduler'
import { ServerImporter } from './servers/importer'
import { ServerInstaller } from './servers/installer'
import { defaultSpawn, killTree, ProcessManager } from './servers/process'
import { ServerService } from './servers/service'
import { ServerStore } from './servers/store'
import { createCrashNotifier } from './notify'
import { SettingsStore } from './settings'
import { ProcessSampler } from './stats/sampler'
import { StatsService } from './stats/service'
import { PlayitAccount } from './tunnel/account'
import { AgentProcess } from './tunnel/agent'
import { createPlayitApi } from './tunnel/api'
import { PlayitdBinary } from './tunnel/binary'
import { TunnelService } from './tunnel/service'

export type SendEvent = <C extends EventChannel>(channel: C, payload: EventPayloads[C]) => void

export interface Services {
  paths: { dataDir: string; serversDir: string }
  http: HttpClient
  providers: Record<ServerType, ServerProvider>
  javaManager: JavaManager
  installer: ServerInstaller
  importer: ServerImporter
  processes: ProcessManager
  servers: ServerService
  crashWatcher: CrashWatcher
  restartScheduler: RestartScheduler
  players: PlayerService
  tunnels: TunnelService
  upnp: UpnpService
  content: ContentService
  stats: StatsService
  backups: BackupService
  backupScheduler: BackupScheduler
  settings: SettingsStore
}

export async function createServices(opts: {
  dataDir: string
  serversDir: string
  send: SendEvent
  openUrl: (url: string) => Promise<void>
  appVersion: string
  desktop: {
    show: (title: string, body: string, onClick: () => void) => void
    isWindowFocused: () => boolean
    focusServer: (id: string) => void
  }
}): Promise<Services> {
  const { dataDir, serversDir, send, openUrl, appVersion, desktop } = opts
  const http = createHttpClient({
    cache: new JsonCache(join(dataDir, 'cache')),
    onStale: (url) => send('net:offline', { url })
  })
  const providers = createProviders({ http, download: downloadFile, runJava })
  const javaManager = new JavaManager({
    root: join(dataDir, 'java'),
    http,
    download: downloadFile,
    extractZip
  })
  const java = new JavaResolver({
    manager: javaManager,
    mojangJavaMajor: createMojangJavaLookup(http),
    probe: probeJava
  })
  const store = new ServerStore(join(dataDir, 'servers.json'))
  await store.load()
  const settings = new SettingsStore(join(dataDir, 'settings.json'))
  await settings.load()
  const installer = new ServerInstaller({
    store,
    providers,
    java,
    emit: (progress) => send('install:progress', progress)
  })
  const importer = new ServerImporter({ store, reservedDirs: { serversDir, dataDir } })
  const processes = new ProcessManager({
    spawn: defaultSpawn,
    kill: killTree,
    onStatus: (event) => {
      send('server:status', event)
      players.onStatus(event)
      tunnels.onServerStatus(event)
      upnp.onServerStatus(event)
      stats.onStatus(event)
      crashWatcher.onStatus(event)
      crashNotifier.onStatus(event)
    },
    onLog: (event) => {
      send('server:log', event)
      players.onLog(event)
      backups.onLog(event)
    },
    onQuietLine: (serverId, line) => {
      stats.onQuietLine(serverId, line)
      players.onQuietLine(serverId, line)
    }
  })
  const players = new PlayerService({
    store,
    processes,
    watch: defaultWatch,
    emit: (event) => send('players:changed', event)
  })
  const sampler = new ProcessSampler({
    spawn: defaultSpawn,
    onSample: (sample) => stats.onSample(sample)
  })
  const stats = new StatsService({
    store,
    processes,
    sampler,
    emit: (event) => send('stats:sample', event)
  })
  const playitDir = join(dataDir, 'playit')
  const playitApi = createPlayitApi()
  const playitBinary = new PlayitdBinary({ dir: playitDir, download: downloadFile })
  const playitAccount = new PlayitAccount({
    file: join(playitDir, 'playit.toml'),
    api: playitApi,
    openUrl
  })
  const playitAgent = new AgentProcess({
    spawn: defaultSpawn,
    kill: killTree,
    exe: () => playitBinary.ensure(),
    secretPath: join(playitDir, 'playit.toml'),
    onEvent: (event) => tunnels.onAgentEvent(event)
  })
  const tunnels = new TunnelService({
    store,
    processes,
    account: playitAccount,
    api: playitApi,
    binary: playitBinary,
    agent: playitAgent,
    emit: (status) => send('tunnel:status', status)
  })
  const upnp = new UpnpService({
    transport: createUpnpTransport(),
    store,
    status: (id) => processes.status(id),
    publicIp: () => publicIp(http),
    emit: (status) => send('upnp:status', status)
  })
  const content = new ContentService({
    store,
    processes,
    providers: createContentProviders({
      userAgent: `Blockhost/${appVersion} (github.com/ToMeXaS/Blockhost)`
    }),
    download: downloadFile,
    onUpdates: (serverId, count) => send('content:updates', { serverId, count })
  })
  const backups = new BackupService({
    store,
    processes,
    settings,
    defaultRoot: join(dataDir, 'backups'),
    isPortFree: (port) => isPortFree(port),
    emitProgress: (event) => send('backup:progress', event),
    emitChanged: (event) => send('backups:changed', event)
  })
  await backups.recover()
  const backupScheduler = new BackupScheduler({
    servers: () => store.list(),
    status: (id) => processes.status(id),
    isBusy: (id) => backups.isBusy(id),
    latestAutoAt: (id) => backups.latestAutoAt(id),
    backup: (id) => backups.create(id, 'auto')
  })
  const servers = new ServerService({
    store,
    installer,
    processes,
    java,
    probeJava,
    isPortFree: (port) => isPortFree(port),
    removeDir: (dir) => rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }),
    folderBytes,
    onUpdated: (before, after) => upnp.onServerUpdated(before, after),
    onRemoved: (rec) => {
      tunnels.onServerRemoved(rec)
      upnp.onServerRemoved(rec)
      crashWatcher.forget(rec.id)
    },
    cancelAutoRestart: (id) => crashWatcher.cancel(id),
    isBackupBusy: (id) => backups.isBusy(id),
    removeBackups: (id) => backups.deleteAll(id)
  })
  const crashWatcher = new CrashWatcher({
    enabled: (id) => store.list().some((s) => s.id === id && autoRestartEnabled(s)),
    status: (id) => processes.status(id),
    isBusy: (id) => backups.isBusy(id),
    start: (id) => servers.start(id),
    log: (id, line) => processes.appendLog(id, line),
    emit: (e) => {
      send('server:autoRestart', e)
      crashNotifier.onAutoRestart(e)
    }
  })
  const crashNotifier = createCrashNotifier({
    ...desktop,
    serverName: (id) => store.list().find((s) => s.id === id)?.name,
    autoRestartOn: (id) => crashWatcher.state(id).restartAt !== null
  })
  const restartScheduler = new RestartScheduler({
    servers: () => store.list(),
    status: (id) => processes.status(id),
    isBusy: (id) => backups.isBusy(id),
    onlineCount: (id) => players.getPlayers(id).then((p) => p.online.length),
    say: (id, text) => processes.sendCommand(id, `say ${text}`),
    restart: (id) => servers.restart(id),
    log: (id, line) => processes.appendLog(id, line)
  })
  return {
    paths: { dataDir, serversDir },
    http,
    providers,
    javaManager,
    installer,
    importer,
    processes,
    servers,
    crashWatcher,
    restartScheduler,
    players,
    tunnels,
    upnp,
    content,
    stats,
    backups,
    backupScheduler,
    settings
  }
}

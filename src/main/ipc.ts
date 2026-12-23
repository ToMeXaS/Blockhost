import { dialog, ipcMain, shell, type BrowserWindow, type OpenDialogOptions } from 'electron'
import { mkdir } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { z } from 'zod'
import type { InvokeChannel } from '../shared/api'
import type { AppPreferences, Result, UpdateStatus } from '../shared/types'
import { diskUsage } from './disk/usage'
import { AppError, toApiError } from './errors'
import { lanIps, publicIp } from './net/ip'
import { isPortFree } from './net/port'
import {
  backupFileSchema,
  commandSchema,
  configChangeSchema,
  configFileIdSchema,
  contentFileSchema,
  contentRefSchema,
  contentSearchSchema,
  createServerSchema,
  dbIdSchema,
  dbRowsQuerySchema,
  dbKeySchema,
  dbChangesSchema,
  dbSqlSchema,
  dbColumnSchema,
  dbSuffixSchema,
  dbTableSchema,
  httpsUrlSchema,
  iconDataSchema,
  importServerSchema,
  idSchema,
  playerNameSchema,
  javaMajorSchema,
  portSchema,
  propertyEntriesSchema,
  restoreAsNewSchema,
  serverPatchSchema,
  serverTypeSchema,
  upgradeSchema,
  versionIdSchema,
  versionSchema
} from './schemas'
import { readIcon, writeIcon } from './servers/icon'
import { isAppFrame } from './appProtocol'
import type { Services } from './services'
import { scanWorlds } from './worlds/scan'

/** Where the app's own page is loaded from; set once by `registerIpc`. */
let appOrigin = ''

function handle<A extends unknown[]>(
  channel: InvokeChannel,
  schema: z.ZodType<A>,
  fn: (...args: A) => unknown
): void {
  ipcMain.handle(channel, async (event, ...raw: unknown[]): Promise<Result<unknown>> => {
    try {
      if (!isAppFrame(event.senderFrame, appOrigin)) {
        throw new AppError('FORBIDDEN', 'This request did not come from Blockhost')
      }
      const args = schema.parse(raw)
      return { ok: true, data: await fn(...args) }
    } catch (err) {
      return { ok: false, error: toApiError(err) }
    }
  })
}

/** What the renderer may do with app updates. */
export interface UpdateControls {
  status(): UpdateStatus
  requestInstall(): void | Promise<void>
  check(): Promise<UpdateStatus>
  download(): void
  setAuto(on: boolean): Promise<void>
}

/** App-wide preferences the renderer may read and change. */
export interface PreferenceControls {
  get(): AppPreferences
  setKeepRunning(on: boolean): Promise<void>
  setOpenAtLogin(on: boolean): void
}

export function registerIpc(
  services: Services,
  getWindow: () => BrowserWindow | null,
  updates: UpdateControls,
  preferences: PreferenceControls,
  origin: string
): void {
  appOrigin = origin
  const {
    servers,
    crashWatcher,
    upgrader,
    installer,
    importer,
    providers,
    javaManager,
    http,
    paths,
    players,
    tunnels,
    upnp,
    content,
    stats,
    backups,
    databases,
    dbBrowser,
    dbEngine
  } = services

  const openDialog = async (options: OpenDialogOptions): Promise<string | null> => {
    const win = getWindow()
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  }

  handle('providers:listVersions', z.tuple([serverTypeSchema]), (type) =>
    providers[type].listVersions()
  )
  handle(
    'providers:listBuilds',
    z.tuple([serverTypeSchema, versionSchema]),
    async (type, version) => (await providers[type].listBuilds?.(version)) ?? []
  )

  handle('servers:list', z.tuple([]), () => servers.list())
  handle('servers:create', z.tuple([createServerSchema]), (input) => servers.create(input))
  handle('servers:pickImportDir', z.tuple([]), async () => {
    const dir = await openDialog({
      title: 'Choose your server folder',
      properties: ['openDirectory']
    })
    if (!dir) return null
    importer.approve(dir)
    return importer.inspect(dir)
  })
  handle('servers:import', z.tuple([importServerSchema]), async (input) => {
    const rec = await importer.import(input)
    return servers.list().find((s) => s.id === rec.id)
  })
  handle('servers:retryInstall', z.tuple([idSchema]), (id) => servers.retryInstall(id))
  handle('servers:upgradeOptions', z.tuple([idSchema]), (id) => upgrader.options(id))
  handle('servers:upgrade', z.tuple([idSchema, upgradeSchema]), (id, input) =>
    upgrader.upgrade(id, input)
  )
  handle('servers:update', z.tuple([idSchema, serverPatchSchema]), (id, patch) =>
    servers.update(id, patch)
  )
  handle(
    'servers:remove',
    z.tuple([idSchema, z.boolean(), z.boolean(), z.boolean().optional()]),
    (id, keepFiles, deleteBackups, deleteDatabases?: boolean) =>
      servers.remove(id, keepFiles, deleteBackups, deleteDatabases ?? false)
  )
  handle('servers:start', z.tuple([idSchema]), (id) => servers.start(id))
  handle('servers:stop', z.tuple([idSchema]), (id) => servers.stop(id))
  handle('servers:restart', z.tuple([idSchema]), (id) => servers.restart(id))
  handle('servers:kill', z.tuple([idSchema]), (id) => servers.kill(id))
  handle('servers:autoRestartState', z.tuple([idSchema]), (id) => crashWatcher.state(id))
  handle('servers:cancelAutoRestart', z.tuple([idSchema]), (id) => crashWatcher.cancel(id))
  handle('servers:sendCommand', z.tuple([idSchema, commandSchema]), (id, command) =>
    servers.sendCommand(id, command)
  )
  handle('servers:getLog', z.tuple([idSchema]), (id) => servers.getLog(id))
  handle('servers:getInstallLog', z.tuple([idSchema]), (id) => installer.getLog(id))
  handle('servers:readProperties', z.tuple([idSchema]), (id) => servers.readProperties(id))
  handle('servers:writeProperties', z.tuple([idSchema, propertyEntriesSchema]), (id, entries) =>
    servers.writeProperties(id, entries)
  )
  handle('servers:listConfigFiles', z.tuple([idSchema]), (id) => servers.listConfigFiles(id))
  handle('servers:readConfigFile', z.tuple([idSchema, configFileIdSchema]), (id, fileId) =>
    servers.readConfigFile(id, fileId)
  )
  handle(
    'servers:writeConfigFile',
    z.tuple([idSchema, configFileIdSchema, configChangeSchema]),
    (id, fileId, change) => servers.writeConfigFile(id, fileId, change)
  )
  handle('servers:getIcon', z.tuple([idSchema]), (id) => readIcon(servers.dir(id)))
  handle('servers:setIcon', z.tuple([idSchema, iconDataSchema]), (id, data) =>
    writeIcon(servers.dir(id), data)
  )
  handle('servers:openFolder', z.tuple([idSchema]), async (id) => {
    const error = await shell.openPath(servers.dir(id))
    if (error) throw new AppError('OPEN_FAILED', error)
  })

  handle('players:get', z.tuple([idSchema]), (id) => players.getPlayers(id))
  handle('players:kick', z.tuple([idSchema, playerNameSchema]), (id, name) =>
    players.kick(id, name)
  )
  handle('stats:get', z.tuple([idSchema]), (id) => stats.snapshot(id))
  handle('disk:get', z.tuple([idSchema]), async (id) => ({
    ...(await diskUsage(servers.dir(id))),
    backupsBytes: await backups.bytes(id)
  }))
  handle('worlds:get', z.tuple([idSchema]), (id) => scanWorlds(servers.dir(id)))
  handle('backups:list', z.tuple([idSchema]), (id) => backups.list(id))
  handle('backups:create', z.tuple([idSchema]), (id) => backups.create(id, 'manual'))
  handle('backups:restore', z.tuple([idSchema, backupFileSchema]), (id, file) =>
    backups.restore(id, file)
  )
  handle(
    'backups:restoreAsNew',
    z.tuple([idSchema, backupFileSchema, restoreAsNewSchema]),
    (id, file, input) => backups.restoreAsNew(id, file, input)
  )
  handle('backups:delete', z.tuple([idSchema, backupFileSchema]), (id, file) =>
    backups.delete(id, file)
  )
  handle('backups:reveal', z.tuple([idSchema, backupFileSchema]), async (id, file) => {
    shell.showItemInFolder(await backups.filePath(id, file))
  })
  handle('backups:openFolder', z.tuple([idSchema]), async (id) => {
    const dir = backups.dirFor(id)
    await mkdir(dir, { recursive: true })
    const error = await shell.openPath(dir)
    if (error) throw new AppError('OPEN_FAILED', error)
  })
  handle('backups:meta', z.tuple([idSchema, backupFileSchema]), (id, file) =>
    backups.meta(id, file)
  )
  handle('backups:location', z.tuple([]), () => backups.location())
  handle('backups:pickLocation', z.tuple([]), async () => {
    const dir = await openDialog({
      title: 'Choose a folder for backups',
      properties: ['openDirectory', 'createDirectory']
    })
    return dir ? backups.setLocation(dir) : backups.location()
  })
  handle('backups:resetLocation', z.tuple([]), () => backups.setLocation(null))

  handle('tunnel:account', z.tuple([]), () => tunnels.account())
  handle('tunnel:link', z.tuple([]), () => tunnels.link())
  handle('tunnel:cancelLink', z.tuple([]), () => tunnels.cancelLink())
  handle('tunnel:unlink', z.tuple([]), () => tunnels.unlink())
  handle('tunnel:setShared', z.tuple([idSchema, z.boolean()]), (id, enabled) =>
    tunnels.setShared(id, enabled)
  )
  handle('tunnel:status', z.tuple([idSchema]), (id) => tunnels.status(id))
  handle('tunnel:retry', z.tuple([idSchema]), (id) => tunnels.retry(id))

  handle('upnp:status', z.tuple([idSchema]), (id) => upnp.status(id))
  handle('upnp:setEnabled', z.tuple([idSchema, z.boolean()]), (id, on) => upnp.setEnabled(id, on))
  handle('upnp:retry', z.tuple([idSchema]), (id) => upnp.retry(id))

  handle('content:fits', z.tuple([idSchema, versionSchema]), (id, v) => content.fits(id, v))
  handle('content:sources', z.tuple([idSchema]), (id) => content.sources(id))
  handle('content:search', z.tuple([idSchema, contentSearchSchema]), (id, req) =>
    content.search(id, req)
  )
  handle('content:project', z.tuple([idSchema, contentRefSchema]), (id, ref) =>
    content.project(id, ref)
  )
  handle('content:versions', z.tuple([idSchema, contentRefSchema, z.boolean()]), (id, ref, all) =>
    content.versions(id, ref, all)
  )
  handle(
    'content:plan',
    z.tuple([idSchema, contentRefSchema, versionIdSchema.optional()]),
    (id, ref, v?: string) => content.plan(id, ref, v)
  )
  handle('content:installed', z.tuple([idSchema]), (id) => content.listInstalled(id))
  handle(
    'content:install',
    z.tuple([idSchema, contentRefSchema, versionIdSchema.optional()]),
    (id, ref, v?: string) => content.install(id, ref, v)
  )
  handle('content:update', z.tuple([idSchema, contentFileSchema]), (id, fileName) =>
    content.update(id, fileName)
  )
  handle(
    'content:remove',
    z.tuple([
      idSchema,
      contentFileSchema,
      z.strictObject({ removeOrphans: z.boolean() }).optional()
    ]),
    (id, fileName, opts?: { removeOrphans: boolean }) => content.remove(id, fileName, opts)
  )
  handle('content:setEnabled', z.tuple([idSchema, contentFileSchema, z.boolean()]), (id, f, on) =>
    content.setEnabled(id, f, on)
  )
  handle('content:updateAll', z.tuple([idSchema]), (id) => content.updateAll(id))
  handle('content:orphans', z.tuple([idSchema, contentFileSchema]), (id, f) =>
    content.orphansOf(id, f)
  )
  handle('content:setIncludeBeta', z.tuple([idSchema, z.boolean()]), (id, v) =>
    content.setIncludeBeta(id, v)
  )

  handle('db:status', z.tuple([]), () => dbEngine.refresh())
  handle('db:retry', z.tuple([]), () => dbEngine.retry())
  handle('db:list', z.tuple([idSchema]), (id) => databases.list(id))
  handle('db:reorder', z.tuple([idSchema, z.array(dbIdSchema).max(100)]), (id, ids) =>
    databases.reorder(id, ids)
  )
  handle('db:create', z.tuple([idSchema, dbSuffixSchema]), async (id, suffix) => {
    const info = await databases.create(id, suffix)
    // A server that is already running must keep the engine up for its new database.
    await servers.onDatabaseCreated(id)
    return info
  })
  handle('db:revealPassword', z.tuple([dbIdSchema]), (dbId) => databases.revealPassword(dbId))
  handle('db:resetPassword', z.tuple([dbIdSchema]), (dbId) => databases.resetPassword(dbId))
  handle('db:delete', z.tuple([dbIdSchema]), (dbId) => databases.remove(dbId))
  handle('db:tables', z.tuple([dbIdSchema]), (dbId) => dbBrowser.tables(dbId))
  handle('db:rows', z.tuple([dbIdSchema, dbTableSchema, dbRowsQuerySchema]), (dbId, table, q) =>
    dbBrowser.rows(dbId, table, q)
  )
  handle(
    'db:cell',
    z.tuple([dbIdSchema, dbTableSchema, dbKeySchema, dbColumnSchema]),
    (dbId, table, key, column) => dbBrowser.cell(dbId, table, key, column)
  )
  handle('db:structure', z.tuple([dbIdSchema, dbTableSchema]), (dbId, table) =>
    dbBrowser.structure(dbId, table)
  )
  handle(
    'db:apply',
    z.tuple([dbIdSchema, dbTableSchema, dbChangesSchema]),
    (dbId, table, changes) => dbBrowser.apply(dbId, table, changes)
  )
  handle('db:query', z.tuple([dbIdSchema, dbSqlSchema]), (dbId, sql) => dbBrowser.query(dbId, sql))
  handle('db:connection', z.tuple([dbIdSchema]), (dbId) => databases.connectionInfo(dbId))

  handle('java:install', z.tuple([javaMajorSchema]), async (major) => {
    await javaManager.ensure(major)
  })

  handle('system:info', z.tuple([]), () => ({
    totalRamMb: Math.floor(totalmem() / 1024 / 1024),
    defaultServersDir: paths.serversDir
  }))
  handle('system:netInfo', z.tuple([portSchema]), async (port) => ({
    lanIps: lanIps(),
    publicIp: await publicIp(http),
    port
  }))
  // Without the public address, which takes a request to an outside service.
  handle('system:lanIps', z.tuple([]), () => lanIps())
  handle('system:checkPort', z.tuple([portSchema]), (port) => isPortFree(port))
  handle('system:pickFolder', z.tuple([]), () =>
    openDialog({
      title: 'Choose a folder for your servers',
      properties: ['openDirectory', 'createDirectory']
    })
  )
  handle('system:pickJava', z.tuple([]), async () => {
    const path = await openDialog({
      title: 'Choose java.exe',
      properties: ['openFile'],
      filters: [{ name: 'Java', extensions: ['exe'] }]
    })
    if (path) servers.approveJavaPath(path)
    return path
  })
  handle('system:openExternal', z.tuple([httpsUrlSchema]), (url) => shell.openExternal(url))

  handle('app:getPreferences', z.tuple([]), () => preferences.get())
  handle('app:setKeepRunning', z.tuple([z.boolean()]), async (on) => {
    await preferences.setKeepRunning(on)
    return preferences.get()
  })
  handle('app:setOpenAtLogin', z.tuple([z.boolean()]), (on) => {
    preferences.setOpenAtLogin(on)
    return preferences.get()
  })

  handle('update:getStatus', z.tuple([]), () => updates.status())
  handle('update:install', z.tuple([]), () => updates.requestInstall())
  handle('update:check', z.tuple([]), () => updates.check())
  handle('update:download', z.tuple([]), () => updates.download())
  handle('update:setAuto', z.tuple([z.boolean()]), (on) => updates.setAuto(on))
}

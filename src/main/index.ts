import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeImage,
  Notification,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  shell,
  Tray,
  type MessageBoxOptions
} from 'electron'
import { autoUpdater } from 'electron-updater'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import iconPath from '../../resources/icon.png?asset'
import type { EventChannel, EventPayloads } from '../shared/api'
import { confirmStopEnabled } from '../shared/types'
import { APP_ORIGIN, APP_SCHEME, isAppFrame, sameOrigin, serveApp } from './appProtocol'
import { AppError } from './errors'
import { registerIpc } from './ipc'
import { hidesOnClose, quitBlocker, type QuitBlocker } from './quitGuard'
import { AUTO_START_DELAY_MS, startOnLaunch } from './servers/autoStart'
import { createServices, type Services } from './services'
import { trayMenu, trayTooltip } from './tray'
import { UpdateService } from './updater'

const QUIT_STOP_TIMEOUT_MS = 60_000
const UPNP_CLOSE_TIMEOUT_MS = 3_000
const DB_SHUTDOWN_TIMEOUT_MS = 12_000
/** Passed by the Windows sign-in entry: start in the tray, without a window. */
const HIDDEN_ARG = '--hidden'
const LOGIN_ITEM = { args: [HIDDEN_ARG] }

const devUrl = is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined
const appOrigin = devUrl ? new URL(devUrl).origin : APP_ORIGIN

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

let mainWindow: BrowserWindow | null = null
let services: Services | null = null
let tray: Tray | null = null
let updates: UpdateService | null = null
let quitting = false
let confirming = false
let dbStopped: Promise<void> | null = null

function send<C extends EventChannel>(channel: C, payload: EventPayloads[C]): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload)
  if (channel === 'server:status') refreshTray()
}

function showWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    // Only once the app is set up; before that, start-up opens the window itself.
    if (tray) createWindow(false)
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

const liveNotifications = new Set<Notification>()

function showDesktopNotification(title: string, body: string, onClick: () => void): void {
  if (!Notification.isSupported()) return
  const note = new Notification({ title, body })
  // Keep a reference so the notification isn't collected before it is clicked.
  liveNotifications.add(note)
  const release = (): void => void liveNotifications.delete(note)
  note.on('click', () => {
    release()
    onClick()
  })
  note.on('close', release)
  note.show()
}

/** A dialog needs a visible parent; one attached to a hidden window would never be seen. */
function showMessage(options: MessageBoxOptions): Promise<{ response: number }> {
  return mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()
    ? dialog.showMessageBox(mainWindow, options)
    : dialog.showMessageBox(options)
}

function openServer(serverId: string): void {
  showWindow()
  send('app:openServer', { serverId })
}

function refreshTray(): void {
  if (services) tray?.setToolTip(trayTooltip(services.servers.list()))
}

/** Stops a server from the tray, asking first when players are online, like the page does. */
async function stopFromTray(id: string): Promise<void> {
  if (!services) return
  const { servers, players } = services
  try {
    const server = servers.list().find((s) => s.id === id)
    if (!server) return
    const online = await players.getPlayers(id).then((p) => p.online.length)
    if (online > 0 && confirmStopEnabled(server)) {
      const { response } = await showMessage({
        type: 'question',
        buttons: ['Stop server', 'Cancel'],
        defaultId: 0,
        cancelId: 1,
        title: 'Blockhost',
        message: `Stop ${server.name}?`,
        detail: `${online} ${online === 1 ? 'player' : 'players'} online will be disconnected.`
      })
      if (response !== 0) return
    }
    servers.stop(id)
  } catch (err) {
    dialog.showErrorBox('Blockhost', err instanceof Error ? err.message : String(err))
  }
}

function createTray(): void {
  const source = nativeImage.createFromPath(iconPath)
  const icon = nativeImage.createEmpty()
  // One sharp size per Windows display scale.
  for (const scaleFactor of [1, 1.25, 1.5, 2, 3]) {
    const size = Math.round(16 * scaleFactor)
    icon.addRepresentation({
      scaleFactor,
      buffer: source.resize({ width: size, height: size, quality: 'best' }).toPNG()
    })
  }
  tray = new Tray(icon)
  tray.on('click', showWindow)
  // Built when opened, so names and states are always current.
  tray.on('right-click', () => {
    tray?.popUpContextMenu(
      Menu.buildFromTemplate(
        trayMenu(services?.servers.list() ?? [], {
          open: showWindow,
          openServer,
          stopServer: (id) => void stopFromTray(id),
          quit: () => app.quit()
        })
      )
    )
  })
  refreshTray()
}

/** Closing the window: hide to the tray while servers are up, otherwise quit as asked. */
function onWindowClose(event: { preventDefault(): void }): void {
  const settings = services?.settings.get()
  const hide =
    tray !== null &&
    hidesOnClose({
      quitting,
      keepRunning: settings?.keepRunning ?? true,
      activeServers: services?.processes.activeIds().length ?? 0
    })
  if (!hide) return holdQuit(event)
  event.preventDefault()
  mainWindow?.hide()
  if (settings?.trayHintShown) return
  showDesktopNotification(
    'Blockhost is still running',
    'Your servers stay up. Use the tray icon to open Blockhost or quit.',
    showWindow
  )
  services?.settings
    .setTrayHintShown()
    .catch((err) => console.warn('Blockhost: could not save settings', err))
}

/** Closes router ports opened with UPnP, giving up after a few seconds. */
function closeUpnp(): Promise<void> {
  if (!services) return Promise.resolve()
  const closed = services.upnp
    .dispose()
    .catch((err) => console.warn('Blockhost: could not close UPnP ports', err))
  return Promise.race([
    closed,
    new Promise<void>((resolve) => setTimeout(resolve, UPNP_CLOSE_TIMEOUT_MS))
  ])
}

/** Shuts the database engine down once (SHUTDOWN, kill after 10 s), giving up after 12 s. */
function stopDatabases(): Promise<void> {
  if (!services) return Promise.resolve()
  if (!dbStopped) {
    const stopped = services.dbEngine
      .shutdown()
      .catch((err) => console.warn('Blockhost: could not stop the database engine', err))
    dbStopped = Promise.race([
      stopped,
      new Promise<void>((resolve) => setTimeout(resolve, DB_SHUTDOWN_TIMEOUT_MS))
    ])
  }
  return dbStopped
}

/** The quit did not happen after all: let the database engine start again. */
function reopenDatabases(): void {
  dbStopped = null
  services?.dbEngine.reopen()
}

function currentQuitBlocker(): QuitBlocker | null {
  if (!services) return null
  return quitBlocker({
    quitting,
    restoring: services.backups.isRestoring(),
    activeServers: services.processes.activeIds().length
  })
}

/** Stops a close or quit that has to wait for a restore, or for the user to confirm it. */
function holdQuit(event: { preventDefault(): void }): void {
  const blocker = currentQuitBlocker()
  if (!blocker) return
  event.preventDefault()
  if (blocker === 'restore') void explainRestore()
  else void confirmQuit()
}

async function explainRestore(): Promise<void> {
  if (confirming) return
  confirming = true
  try {
    const options: MessageBoxOptions = {
      type: 'info',
      buttons: ['OK'],
      title: 'Blockhost',
      message: 'A restore or version change is still running.',
      detail:
        'Quitting now could leave the server or its databases incomplete. Close Blockhost again once it has finished.'
    }
    await showMessage(options)
  } finally {
    confirming = false
  }
}

function quitNow(): void {
  app.quit()
}

async function confirmQuit(finish: () => void = quitNow): Promise<void> {
  if (confirming || !services) return
  confirming = true
  try {
    const { processes } = services
    const ids = processes.activeIds()
    const installing = finish !== quitNow
    const options: MessageBoxOptions = {
      type: 'question',
      buttons: ['Stop servers and quit', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      title: 'Blockhost',
      message:
        ids.length === 1
          ? 'A server is still running.'
          : `${ids.length} servers are still running.`,
      detail: installing
        ? 'Blockhost will send "stop" to each server so the worlds are saved, then restart to install the update.'
        : 'Blockhost will send "stop" to each server so the worlds are saved, then quit.'
    }
    const { response } = await showMessage(options)
    if (response !== 0) return
    quitting = true
    services.crashWatcher.dispose()
    services.restartScheduler.dispose()
    services.control.dispose()
    services.servers.cancelRestarts()
    const upnpClosed = closeUpnp()
    for (const id of ids) processes.stop(id)
    const stopped = await Promise.all(
      ids.map((id) => processes.waitForExit(id, QUIT_STOP_TIMEOUT_MS))
    )
    await Promise.all(ids.filter((_, i) => !stopped[i]).map((id) => processes.kill(id)))
    // One may have been started while the servers were stopping.
    await services.backups.restoresDone()
    // After the servers, so plugins can save to their databases on the way down.
    await Promise.all([upnpClosed, stopDatabases()])
    try {
      finish()
    } catch (err) {
      quitting = false
      reopenDatabases()
      console.error('Blockhost: failed to finish quit', err)
    }
  } finally {
    confirming = false
  }
}

async function requestUpdateInstall(): Promise<void> {
  if (!updates) return
  if (updates.status().state !== 'ready')
    throw new AppError('NO_UPDATE', 'No update is ready to install')
  const blocker = currentQuitBlocker()
  if (blocker === 'restore')
    throw new AppError(
      'RESTORE_RUNNING',
      'Wait for the restore or version change to finish before updating'
    )
  if (blocker === 'servers') {
    void confirmQuit(() => updates!.install())
  } else {
    quitting = true
    services?.crashWatcher.dispose()
    services?.restartScheduler.dispose()
    services?.control.dispose()
    await stopDatabases()
    try {
      updates.install()
    } catch (err) {
      quitting = false
      reopenDatabases()
      throw err
    }
  }
}

function createWindow(hidden: boolean): void {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 860,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    title: 'Blockhost',
    backgroundColor: '#1f2023',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false
    }
  })
  mainWindow = win

  win.on('ready-to-show', () => {
    if (!hidden) win.show()
  })
  win.on('close', onWindowClose)
  win.on('closed', () => {
    mainWindow = null
  })

  void win.loadURL(devUrl ?? `${APP_ORIGIN}/index.html`)
}

/** The page may copy text; camera, location, notifications and the rest are always refused. */
function lockDownSession(): void {
  const ses = session.defaultSession
  const allowed = (permission: string): boolean => permission === 'clipboard-sanitized-write'
  ses.setPermissionRequestHandler((contents, permission, callback) =>
    callback(allowed(permission) && !!contents && isAppFrame(contents.mainFrame, appOrigin))
  )
  ses.setPermissionCheckHandler(
    (_contents, permission, origin) => allowed(permission) && sameOrigin(origin, appOrigin)
  )
  ses.setDevicePermissionHandler(() => false)
}

// Applies to every page the app could ever open, not just the main window.
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (URL.canParse(url) && new URL(url).protocol === 'https:') void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event) => {
    if (!sameOrigin(event.url, appOrigin)) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
})

app.on('before-quit', holdQuit)

app.on('window-all-closed', () => app.quit())
app.on('will-quit', (event) => {
  services?.control.dispose()
  // Give the database engine a clean SHUTDOWN if it may be running, then quit again.
  const db = services?.dbEngine.status().state
  if (!dbStopped && db && db !== 'stopped' && db !== 'not-installed') {
    event.preventDefault()
    quitting = true
    services?.crashWatcher.dispose()
    services?.restartScheduler.dispose()
    void stopDatabases().then(() => app.quit())
    return
  }
  void stopDatabases()
  services?.crashWatcher.dispose()
  services?.restartScheduler.dispose()
  services?.tunnels.dispose()
  // Best effort only: the app may exit before the router answers. The awaited close in
  // confirmQuit, the one-hour lease and the startup cleanup are the real protection.
  void closeUpnp()
  services?.stats.dispose()
  services?.backupScheduler.dispose()
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', showWindow)

  app.whenReady().then(async () => {
    electronApp.setAppUserModelId('com.blockhost.app')
    lockDownSession()
    const rendererDir = join(__dirname, '../renderer')
    protocol.handle(APP_SCHEME, (request) => serveApp(rendererDir, request.url))
    app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
    try {
      services = await createServices({
        dataDir: join(app.getPath('appData'), 'Blockhost'),
        serversDir: join(app.getPath('documents'), 'MinecraftServers'),
        send,
        openUrl: (url) => shell.openExternal(url),
        appVersion: app.getVersion(),
        crypto: {
          available: () => safeStorage.isEncryptionAvailable(),
          encrypt: (s) => safeStorage.encryptString(s),
          decrypt: (b) => safeStorage.decryptString(b)
        },
        desktop: {
          show: showDesktopNotification,
          isWindowFocused: () =>
            !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused(),
          focusServer: openServer
        }
      })
    } catch (err) {
      dialog.showErrorBox(
        'Blockhost could not start',
        err instanceof Error ? err.message : String(err)
      )
      app.exit(1)
      return
    }
    updates = new UpdateService({
      updater: autoUpdater,
      enabled: app.isPackaged,
      auto: services.settings.get().autoUpdate ?? true,
      currentVersion: app.getVersion(),
      emit: (status) => send('update:status', status)
    })
    registerIpc(
      services,
      () => mainWindow,
      {
        status: () => updates!.status(),
        requestInstall: requestUpdateInstall,
        check: () => updates!.check({ manual: true }),
        download: () => updates!.download(),
        setAuto: async (on) => {
          await services!.settings.setAutoUpdate(on)
          updates!.setAuto(on)
        }
      },
      {
        get: () => ({
          keepRunning: services!.settings.get().keepRunning ?? true,
          openAtLogin: app.isPackaged && app.getLoginItemSettings(LOGIN_ITEM).openAtLogin,
          canOpenAtLogin: app.isPackaged
        }),
        setKeepRunning: (on) => services!.settings.setKeepRunning(on),
        setOpenAtLogin: (on) => {
          if (!app.isPackaged)
            throw new AppError('NOT_INSTALLED', 'Only the installed app can start with Windows')
          app.setLoginItemSettings({ ...LOGIN_ITEM, openAtLogin: on })
        }
      },
      appOrigin
    )
    createTray()
    createWindow(process.argv.includes(HIDDEN_ARG))
    updates.start()
    services.backupScheduler.start()
    services.restartScheduler.start()
    void services.control.sync()
    services.upnp
      .cleanupStale()
      .catch((err) => console.warn('Blockhost: could not clean up UPnP ports', err))
    const launchServers = (): void => {
      void startOnLaunch({
        servers: () => services!.servers.list(),
        start: (id) => services!.servers.start(id),
        onError: (serverId, message) => send('server:autoStartFailed', { serverId, message })
      })
    }
    // Wait for the renderer so it receives any start errors.
    if (mainWindow) {
      mainWindow.webContents.once('did-finish-load', () =>
        setTimeout(launchServers, AUTO_START_DELAY_MS)
      )
    } else setTimeout(launchServers, AUTO_START_DELAY_MS)
    // Timers stall while the machine sleeps, so check as soon as it wakes.
    powerMonitor.on('resume', () => void updates?.check())
  })
}

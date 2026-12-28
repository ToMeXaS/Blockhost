import type {
  ConfigFileChange,
  ConfigFileContent,
  ConfigFileId,
  ConfigFileInfo,
  CreateServerInput,
  PropertyEntry,
  ServerPatch,
  ServerRecord,
  ServerStatusEvent,
  ServerView,
  UpdateResult
} from '../../shared/types'
import { AppError } from '../errors'
import type { JavaResolver } from '../java/resolver'
import { listConfigFiles, readConfigFile, writeConfigFile } from './configFiles'
import type { ServerInstaller } from './installer'
import type { ProcessManager } from './process'
import { readPropertiesFile, updateProperties, writePropertiesFile } from './properties'
import type { ServerStore } from './store'

/** How long a restart waits before saying in the console that it is still waiting. */
export const RESTART_STOP_TIMEOUT_MS = 120_000
/** How much longer it then waits for a server that is slow to stop before giving up. */
export const RESTART_LATE_STOP_MS = 60 * 60_000

export interface ServerServiceDeps {
  store: ServerStore
  installer: Pick<ServerInstaller, 'create' | 'retry' | 'isInstalling'>
  processes: Pick<
    ProcessManager,
    | 'status'
    | 'isActive'
    | 'start'
    | 'stop'
    | 'kill'
    | 'waitForExit'
    | 'sendCommand'
    | 'getLog'
    | 'runningSince'
  >
  java: Pick<JavaResolver, 'forStart' | 'requiredMajor'>
  probeJava: (javaPath: string) => Promise<number | null>
  isPortFree: (port: number) => Promise<boolean>
  removeDir: (dir: string) => Promise<void>
  folderBytes: (dir: string) => Promise<number>
  /** Called after a patch is saved, with the record before and after. */
  onUpdated?: (before: ServerRecord, after: ServerRecord) => void
  /** Called after a server has been removed from the store. */
  onRemoved?: (rec: ServerRecord) => void
  /** Drops a pending automatic restart; called on user stop, kill and delete. */
  cancelAutoRestart?: (id: string) => void
  /** A restart is still waiting for the server to stop after the first timeout. */
  onRestartSlow?: (id: string) => void
  /** True while a backup or restore holds the server. */
  isBackupBusy?: (id: string) => boolean
  /** Deletes the server's backups; used when the user ticks the box on delete. */
  removeBackups?: (id: string) => Promise<void>
  /** Holds the database engine for a starting server; null when it has no databases. */
  dbHold?: (serverId: string) => Promise<(() => void) | null>
  /** Deletes the server's databases; used when the user ticks the box on delete. */
  removeDatabases?: (id: string) => Promise<void>
}

/** Builds `dbHold`: only servers with databases keep the engine running. */
export function dbHoldFor(
  hasDatabases: (serverId: string) => boolean,
  hold: (reason: string) => Promise<() => void>
): (serverId: string) => Promise<(() => void) | null> {
  return async (serverId) => (hasDatabases(serverId) ? hold(`server:${serverId}`) : null)
}

export class ServerService {
  private readonly deps: ServerServiceDeps
  private readonly approvedJavaPaths = new Set<string>()
  /** Database engine holds taken by running servers, released when they stop or crash. */
  private readonly dbReleases = new Map<string, () => void>()
  /** Servers whose hold for a newly created database is still being taken. */
  private readonly pendingHolds = new Set<string>()

  /** Restarts waiting for their server to stop; removed when something else takes over. */
  private readonly restarts = new Map<string, symbol>()

  constructor(deps: ServerServiceDeps) {
    this.deps = deps
  }

  /** Called by the main-process file picker; only these paths may become a custom Java. */
  approveJavaPath(path: string): void {
    this.approvedJavaPaths.add(path)
  }

  list(): ServerView[] {
    return this.deps.store.list().map((rec) => this.view(rec))
  }

  dir(id: string): string {
    return this.deps.store.get(id).dir
  }

  getLog(id: string): string[] {
    this.deps.store.get(id)
    return this.deps.processes.getLog(id)
  }

  async create(input: CreateServerInput): Promise<ServerView> {
    return this.view(await this.deps.installer.create(input))
  }

  async retryInstall(id: string): Promise<ServerView> {
    return this.view(await this.deps.installer.retry(id))
  }

  async update(id: string, patch: ServerPatch): Promise<UpdateResult> {
    const rec = this.deps.store.get(id)
    let warning: string | undefined

    if (patch.name !== undefined) {
      const name = patch.name.trim()
      const taken = this.deps.store
        .list()
        .some((s) => s.id !== id && s.name.toLowerCase() === name.toLowerCase())
      if (taken) throw new AppError('NAME_TAKEN', `A server named "${name}" already exists`)
    }

    let javaPath = rec.javaPath
    if (patch.javaPath === null) {
      javaPath = undefined
    } else if (patch.javaPath !== undefined && patch.javaPath !== rec.javaPath) {
      if (!this.approvedJavaPaths.has(patch.javaPath)) {
        throw new AppError('JAVA_NOT_APPROVED', 'Choose the Java executable with the Browse button')
      }
      const major = await this.deps.probeJava(patch.javaPath)
      if (major === null)
        throw new AppError('JAVA_INVALID', `${patch.javaPath} is not a working Java`)
      const required = await this.deps.java.requiredMajor(rec.mcVersion)
      if (major < required) {
        warning = `This Java is version ${major}, but Minecraft ${rec.mcVersion} needs Java ${required}. The server may not start.`
      }
      javaPath = patch.javaPath
    }

    if (patch.port !== undefined && patch.port !== rec.port && rec.installState === 'ready') {
      await updateProperties(rec.dir, { 'server-port': String(patch.port) })
    }

    let diskLimitMb = rec.diskLimitMb
    if (patch.diskLimitMb !== undefined) diskLimitMb = patch.diskLimitMb ?? undefined

    if (patch.autoRestart === false) this.deps.cancelAutoRestart?.(id)
    const updated = await this.deps.store.update(id, {
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.ramMb !== undefined ? { ramMb: patch.ramMb } : {}),
      ...(patch.port !== undefined ? { port: patch.port } : {}),
      ...(patch.jvmArgs !== undefined ? { jvmArgs: patch.jvmArgs } : {}),
      ...(patch.backup !== undefined ? { backup: patch.backup } : {}),
      ...(patch.autoRestart !== undefined ? { autoRestart: patch.autoRestart } : {}),
      ...(patch.startOnLaunch !== undefined ? { startOnLaunch: patch.startOnLaunch } : {}),
      ...(patch.optimizedFlags !== undefined ? { optimizedFlags: patch.optimizedFlags } : {}),
      ...(patch.confirmStop !== undefined ? { confirmStop: patch.confirmStop } : {}),
      ...(patch.allowControl !== undefined ? { allowControl: patch.allowControl } : {}),
      ...(patch.upnp !== undefined ? { upnp: patch.upnp } : {}),
      ...(patch.dailyRestart !== undefined
        ? { dailyRestart: patch.dailyRestart ?? undefined }
        : {}),
      javaPath,
      diskLimitMb
    })
    this.deps.onUpdated?.(rec, updated)
    return { server: this.view(updated), ...(warning ? { warning } : {}) }
  }

  async remove(
    id: string,
    keepFiles: boolean,
    deleteBackups = false,
    deleteDatabases = false
  ): Promise<void> {
    this.deps.cancelAutoRestart?.(id)
    if (this.deps.processes.isActive(id)) {
      throw new AppError('SERVER_RUNNING', 'Stop the server before deleting it')
    }
    if (this.deps.installer.isInstalling(id)) {
      throw new AppError('INSTALLING', 'Wait for the installation to finish before deleting')
    }
    this.assertNotBackingUp(id)
    const rec = this.deps.store.get(id)
    // Databases go first: if that fails the server stays, so the user can retry.
    if (deleteDatabases) await this.deps.removeDatabases?.(id)
    await this.deps.store.remove(id)
    this.deps.onRemoved?.(rec)
    if (!keepFiles) await this.deps.removeDir(rec.dir)
    if (deleteBackups) await this.deps.removeBackups?.(id)
  }

  async start(id: string): Promise<void> {
    const rec = this.deps.store.get(id)
    if (rec.installState !== 'ready' || !rec.launch) {
      throw new AppError('NOT_INSTALLED', 'This server has not finished installing')
    }
    this.assertNotBackingUp(id)
    if (this.deps.processes.isActive(id)) {
      throw new AppError('ALREADY_RUNNING', 'The server is already running')
    }
    if (!(await this.deps.isPortFree(rec.port))) {
      throw new AppError('PORT_IN_USE', `Port ${rec.port} is already in use by another program`, {
        port: rec.port
      })
    }
    if (rec.diskLimitMb !== undefined) {
      const usedBytes = await this.deps.folderBytes(rec.dir)
      const limitBytes = rec.diskLimitMb * 1024 ** 2
      if (usedBytes >= limitBytes) {
        const gb = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(1)} GB`
        throw new AppError(
          'DISK_LIMIT',
          `This server uses ${gb(usedBytes)} of its ${rec.diskLimitMb / 1024} GB disk limit. Free up space or raise the limit in Settings.`,
          { usedBytes, limitBytes }
        )
      }
    }
    const javaPath = await this.deps.java.forStart(rec)
    const release = (await this.deps.dbHold?.(id)) ?? null
    try {
      this.deps.processes.start(rec, javaPath)
    } catch (err) {
      release?.()
      throw err
    }
    // Stop and crash events are asynchronous, so a hold left over from an earlier run is
    // swapped out only once this start has succeeded.
    this.releaseDatabases(id)
    if (release) this.dbReleases.set(id, release)
  }

  /**
   * A database was just created: a running server that held nothing at start now needs the
   * engine kept up until it stops. Never throws; the database itself was created fine.
   */
  async onDatabaseCreated(serverId: string): Promise<void> {
    if (!this.deps.dbHold || this.dbReleases.has(serverId) || this.pendingHolds.has(serverId)) {
      return
    }
    if (!this.deps.processes.isActive(serverId)) return
    this.pendingHolds.add(serverId)
    try {
      const release = await this.deps.dbHold(serverId)
      if (!release) return
      if (this.dbReleases.has(serverId) || !this.deps.processes.isActive(serverId)) release()
      else this.dbReleases.set(serverId, release)
    } catch (err) {
      console.warn('Blockhost: could not keep the database engine up for a running server', err)
    } finally {
      this.pendingHolds.delete(serverId)
    }
  }

  /** Fed from the process status fan-out; lets go of the database engine once a server is down. */
  onStatus(event: ServerStatusEvent): void {
    if (event.status === 'stopped' || event.status === 'crashed') {
      this.releaseDatabases(event.serverId)
    }
  }

  stop(id: string): void {
    this.deps.cancelAutoRestart?.(id)
    this.restarts.delete(id)
    this.assertNotBackingUp(id)
    this.deps.processes.stop(id)
  }

  async restart(id: string): Promise<void> {
    this.deps.cancelAutoRestart?.(id)
    this.assertNotBackingUp(id)
    if (this.deps.processes.isActive(id)) {
      const restart = Symbol(id)
      this.restarts.set(id, restart)
      this.deps.processes.stop(id)
      const stopped = await this.waitForStop(id)
      // A stop, kill, quit or newer restart took over while this one waited.
      if (this.restarts.get(id) !== restart) return
      this.restarts.delete(id)
      if (!stopped) throw new AppError('STOP_TIMEOUT', 'The server did not stop within an hour')
    }
    await this.start(id)
  }

  /** Drops every waiting restart, so quitting doesn't start servers it has just stopped. */
  cancelRestarts(): void {
    this.restarts.clear()
  }

  /** Large worlds can take minutes to save, so a slow stop is reported, not given up on. */
  private async waitForStop(id: string): Promise<boolean> {
    const { processes } = this.deps
    if (await processes.waitForExit(id, RESTART_STOP_TIMEOUT_MS)) return true
    this.deps.onRestartSlow?.(id)
    return processes.waitForExit(id, RESTART_LATE_STOP_MS)
  }

  kill(id: string): Promise<void> {
    this.deps.cancelAutoRestart?.(id)
    this.restarts.delete(id)
    return this.deps.processes.kill(id)
  }

  sendCommand(id: string, command: string): void {
    this.deps.processes.sendCommand(id, command)
  }

  readProperties(id: string): Promise<PropertyEntry[]> {
    return readPropertiesFile(this.deps.store.get(id).dir)
  }

  async writeProperties(id: string, entries: PropertyEntry[]): Promise<void> {
    const rec = this.deps.store.get(id)
    await writePropertiesFile(rec.dir, entries)
    const portValue = entries.find((e) => e.key === 'server-port')?.value
    const port = portValue && /^\d+$/.test(portValue) ? Number(portValue) : NaN
    if (port >= 1 && port <= 65535 && port !== rec.port) await this.deps.store.update(id, { port })
  }

  listConfigFiles(id: string): Promise<ConfigFileInfo[]> {
    return listConfigFiles(this.deps.store.get(id).dir)
  }

  readConfigFile(id: string, fileId: ConfigFileId): Promise<ConfigFileContent> {
    return readConfigFile(this.deps.store.get(id).dir, fileId)
  }

  writeConfigFile(id: string, fileId: ConfigFileId, change: ConfigFileChange): Promise<void> {
    return writeConfigFile(this.deps.store.get(id).dir, fileId, change)
  }

  private releaseDatabases(id: string): void {
    const release = this.dbReleases.get(id)
    if (!release) return
    this.dbReleases.delete(id)
    release()
  }

  private assertNotBackingUp(id: string): void {
    if (this.deps.isBackupBusy?.(id)) {
      throw new AppError('BACKUP_BUSY', 'Wait for the backup, restore or version change to finish')
    }
  }

  private view(rec: ServerRecord): ServerView {
    const runningSince = this.deps.processes.runningSince(rec.id)
    return {
      ...rec,
      status: this.deps.processes.status(rec.id),
      ...(runningSince !== undefined ? { runningSince } : {})
    }
  }
}

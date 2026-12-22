import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_BACKUP_SETTINGS,
  type BackupFailure,
  type BackupInfo,
  type BackupKind,
  type BackupList,
  type BackupLocation,
  type BackupMeta,
  type BackupProgress,
  type BackupsChangedEvent,
  type DatabaseInfo,
  type RestoreAsNewInput,
  type ServerLogEvent,
  type ServerRecord
} from '../../shared/types'
import { databaseName, serverSlug } from '../db/names'
import { AppError } from '../errors'
import type { ProcessManager } from '../servers/process'
import type { ServerStore } from '../servers/store'
import type { SettingsStore } from '../settings'
import { updateProperties } from '../servers/properties'
import { isEmptyOrMissingDir, pathExists } from '../util/fs'
import {
  DATABASES_DIR,
  extractDatabases,
  readMeta,
  unzipTo,
  zipFolder,
  type ExtraFile
} from './archive'
import {
  backupFileName,
  isBackupFileName,
  listBackups,
  parseBackupFileName,
  pickPruned
} from './store'

export const SAVE_TIMEOUT_MS = 60_000
const SAVED_PATTERN = /Saved the (game|world)/i
const STAGING_SUFFIX = '.blockhost-restoring'
const OLD_SUFFIX = '.blockhost-old'
const RM_OPTS = { recursive: true, force: true, maxRetries: 3, retryDelay: 200 } as const

/** What backups need from the database side; dump/import hold the engine themselves. */
export interface BackupDatabases {
  list(serverId: string): DatabaseInfo[]
  createNamed(serverId: string, name: string): Promise<DatabaseInfo>
  recreate(id: string): Promise<void>
  remove(id: string): Promise<void>
  dump(name: string, file: string): Promise<void>
  /** Imports `file` into the database, connected as the database's own account. */
  import(db: DatabaseInfo, file: string): Promise<void>
}

export interface BackupServiceDeps {
  store: Pick<ServerStore, 'get' | 'list' | 'add' | 'update' | 'remove'>
  processes: Pick<ProcessManager, 'isActive' | 'status' | 'sendCommand' | 'appendLog'>
  settings: Pick<SettingsStore, 'get' | 'setBackupsDir'>
  defaultRoot: string
  isPortFree: (port: number) => Promise<boolean>
  emitProgress: (event: BackupProgress) => void
  emitChanged: (event: BackupsChangedEvent) => void
  now?: () => Date
  newId?: () => string
  saveTimeoutMs?: number
  databases?: BackupDatabases
  /** Called with the reason each time an automatic backup fails. */
  onAutoFailure?: (serverId: string, message: string) => void
}

/** The part of a database name after the server's slug, e.g. `main` in `survival_main`. */
function suffixOf(name: string, serverName: string): string {
  const prefix = `${serverSlug(serverName)}_`
  return name.startsWith(prefix) && name.length > prefix.length ? name.slice(prefix.length) : name
}

interface SaveWaiter {
  serverId: string
  resolve: () => void
}

export class BackupService {
  private readonly deps: BackupServiceDeps
  private readonly busy = new Set<string>()
  private readonly restores = new Set<Promise<unknown>>()
  private readonly waiters = new Set<SaveWaiter>()
  private readonly failures = new Map<string, BackupFailure>()

  constructor(deps: BackupServiceDeps) {
    this.deps = deps
  }

  isBusy(id: string): boolean {
    return this.busy.has(id)
  }

  /** True while a restore or version change runs; quitting now could leave it half-done. */
  isRestoring(): boolean {
    return this.restores.size > 0
  }

  /** Resolves once the restores running now have finished or failed. */
  async restoresDone(): Promise<void> {
    await Promise.allSettled([...this.restores])
  }

  location(): BackupLocation {
    const custom = this.deps.settings.get().backupsDir
    return custom
      ? { dir: custom, isDefault: false }
      : { dir: this.deps.defaultRoot, isDefault: true }
  }

  /** Checks the folder is writable before saving it. `null` resets to the default. */
  async setLocation(dir: string | null): Promise<BackupLocation> {
    if (dir !== null) {
      const probe = join(dir, `.blockhost-write-test-${Date.now()}`)
      try {
        await mkdir(dir, { recursive: true })
        await writeFile(probe, '')
        await rm(probe, { force: true })
      } catch (err) {
        throw new AppError(
          'BACKUP_DIR_UNWRITABLE',
          `Blockhost can't write to ${dir}: ${(err as Error).message}`
        )
      }
    }
    await this.deps.settings.setBackupsDir(dir)
    return this.location()
  }

  dirFor(id: string): string {
    return join(this.location().dir, id)
  }

  async list(id: string): Promise<BackupList> {
    this.deps.store.get(id)
    return {
      items: await listBackups(this.dirFor(id)),
      lastAutoFailure: this.failures.get(id) ?? null
    }
  }

  async latestAutoAt(id: string): Promise<number | null> {
    const latest = (await listBackups(this.dirFor(id))).find((b) => b.kind === 'auto')
    return latest ? Date.parse(latest.createdAt) : null
  }

  async bytes(id: string): Promise<number> {
    return (await listBackups(this.dirFor(id))).reduce((sum, b) => sum + b.bytes, 0)
  }

  /** Absolute path of one of this server's backups; validates the name. */
  async filePath(id: string, file: string): Promise<string> {
    if (!isBackupFileName(file)) throw new AppError('INVALID_INPUT', 'Not a backup file name')
    const path = join(this.dirFor(id), file)
    if (!(await pathExists(path))) throw new AppError('NOT_FOUND', 'That backup no longer exists')
    return path
  }

  async create(id: string, kind: 'manual' | 'auto'): Promise<BackupInfo> {
    try {
      const info = await this.withLock(id, async () => {
        const created = await this.backup(id, kind)
        if (kind === 'auto') {
          try {
            await this.prune(id)
          } catch {
            // A locked old zip is retried at the next automatic backup.
          }
        }
        return created
      })
      if (kind === 'auto' && this.failures.delete(id)) this.deps.emitChanged({ serverId: id })
      return info
    } catch (err) {
      if (kind === 'auto' && !(err instanceof AppError && err.code === 'BUSY')) {
        const { message } = err as Error
        this.failures.set(id, { at: this.now().toISOString(), message })
        this.deps.emitChanged({ serverId: id })
        this.deps.onAutoFailure?.(id, message)
      }
      throw err
    }
  }

  meta(id: string, file: string): Promise<BackupMeta | null> {
    return this.filePath(id, file).then(readMeta)
  }

  /**
   * Holds the server for a version change like a restore does: nothing can start, back up or
   * quit until `fn` is done. `fn` gets a function that makes the safety backup.
   */
  changingVersion<T>(
    id: string,
    fn: (backup: () => Promise<BackupInfo>) => Promise<T>
  ): Promise<T> {
    return this.restoring(id, () => fn(() => this.backup(id, 'pre-update')))
  }

  /** Replaces the server folder with the backup. The server must be stopped. */
  restore(id: string, file: string): Promise<void> {
    return this.restoring(id, async () => {
      const rec = this.deps.store.get(id)
      if (this.deps.processes.isActive(id)) {
        throw new AppError('SERVER_RUNNING', 'Stop the server before restoring a backup')
      }
      const zip = await this.filePath(id, file)
      const meta = await readMeta(zip)
      const dbNames = meta?.databases ?? []
      // Dumps are extracted first, so a backup missing one fails before anything changes.
      await this.withDumps(zip, dbNames, async (dumps) => {
        const safe = await this.restoreFiles(rec, zip, meta, dbNames.length > 0)
        try {
          await this.importInPlace(id, dumps, safe)
        } finally {
          this.deps.emitChanged({ serverId: id })
        }
      })
    })
  }

  /**
   * Swaps the server folder for the backup's files, after taking a pre-restore backup when
   * there is a folder to back up. Resolves with whether that safety backup was taken.
   */
  private async restoreFiles(
    rec: ServerRecord,
    zip: string,
    meta: BackupMeta | null,
    skipDatabases: boolean
  ): Promise<boolean> {
    const id = rec.id
    const staging = `${rec.dir}${STAGING_SUFFIX}`
    const old = `${rec.dir}${OLD_SUFFIX}`
    if (!(await pathExists(rec.dir)) && (await pathExists(old))) await rename(old, rec.dir)
    const safe = await pathExists(rec.dir)
    if (safe) await this.backup(id, 'pre-restore')

    await rm(staging, RM_OPTS)
    try {
      await unzipTo(
        zip,
        staging,
        (percent) => this.deps.emitProgress({ serverId: id, op: 'restore', percent }),
        { skipDatabases }
      )
    } catch (err) {
      await rm(staging, RM_OPTS)
      throw err
    }

    await rm(old, RM_OPTS)
    const hadDir = await pathExists(rec.dir)
    try {
      if (hadDir) await rename(rec.dir, old)
    } catch (err) {
      await rm(staging, RM_OPTS)
      throw new AppError(
        'RESTORE_LOCKED',
        `Could not replace the server folder. Close any program using it and try again. (${(err as Error).message})`
      )
    }
    try {
      await rename(staging, rec.dir)
    } catch (err) {
      if (hadDir) await rename(old, rec.dir)
      await rm(staging, RM_OPTS)
      throw err
    }
    await rm(old, RM_OPTS).catch(() => {})

    if (meta) {
      const s = meta.server
      const differs =
        s.type !== rec.type ||
        s.mcVersion !== rec.mcVersion ||
        s.build !== rec.build ||
        JSON.stringify(s.launch) !== JSON.stringify(rec.launch)
      if (differs) {
        await this.deps.store.update(id, {
          type: s.type,
          mcVersion: s.mcVersion,
          build: s.build,
          launch: s.launch
        })
      }
    }
    return safe
  }

  /** Unpacks a Blockhost-made backup into a new folder and registers it as a new server. */
  restoreAsNew(id: string, file: string, input: RestoreAsNewInput): Promise<ServerRecord> {
    return this.restoring(id, async () => {
      const zip = await this.filePath(id, file)
      const meta = await readMeta(zip)
      if (!meta) {
        throw new AppError(
          'NO_METADATA',
          'This backup was not made by Blockhost, so it can only be restored over an existing server'
        )
      }
      const name = input.name.trim()
      const taken = this.deps.store.list().some((s) => s.name.toLowerCase() === name.toLowerCase())
      if (taken) throw new AppError('NAME_TAKEN', `A server named "${name}" already exists`)
      if (!(await isEmptyOrMissingDir(input.dir))) {
        throw new AppError('DIR_NOT_EMPTY', 'Choose an empty folder for the restored server')
      }
      if (!(await this.deps.isPortFree(input.port))) {
        throw new AppError('PORT_IN_USE', `Port ${input.port} is already in use`, {
          port: input.port
        })
      }

      const dbNames = meta.databases ?? []
      const existed = await pathExists(input.dir)
      const s = meta.server
      const rec: ServerRecord = {
        id: (this.deps.newId ?? randomUUID)(),
        name,
        type: s.type,
        mcVersion: s.mcVersion,
        ...(s.build ? { build: s.build } : {}),
        dir: input.dir,
        ramMb: s.ramMb,
        port: input.port,
        jvmArgs: s.jvmArgs,
        ...(s.launch ? { launch: s.launch } : {}),
        installState: 'ready',
        createdAt: this.now().toISOString()
      }
      const created: { from: string; info: DatabaseInfo }[] = []
      let added = false
      try {
        await this.withDumps(zip, dbNames, async (dumps) => {
          await unzipTo(
            zip,
            input.dir,
            (percent) => this.deps.emitProgress({ serverId: id, op: 'restore', percent }),
            { skipDatabases: dbNames.length > 0 }
          )
          if (s.port !== input.port) {
            await updateProperties(input.dir, { 'server-port': String(input.port) })
          }
          await this.deps.store.add(rec)
          added = true
          // New names follow the new server: `survival_main` becomes `<new slug>_main`.
          for (const [old, dumpFile] of Object.entries(dumps)) {
            const info = await this.createDatabase(
              rec.id,
              databaseName(rec.name, suffixOf(old, s.name))
            )
            created.push({ from: old, info })
            await this.db().import(info, dumpFile)
          }
        })
      } catch (err) {
        for (const { info } of created) {
          await this.deps.databases?.remove(info.id).catch(() => {})
        }
        if (added) await this.deps.store.remove(rec.id).catch(() => {})
        await this.cleanupRestored(input.dir, existed)
        throw err
      }
      for (const { from, info } of created) this.logRenamed(rec.id, from, info.name)
      return rec
    })
  }

  /**
   * Imports each dump into the server's database of the same name, emptied first, or into a
   * new one when it no longer exists. Without a safety backup (`safe` false) an existing
   * database is left alone, since emptying it could not be undone. Carries on past failures,
   * then reports them together.
   */
  private async importInPlace(
    id: string,
    dumps: Record<string, string>,
    safe: boolean
  ): Promise<void> {
    let failed = 0
    let skipped = false
    for (const [name, dumpFile] of Object.entries(dumps)) {
      try {
        const existing = this.db()
          .list(id)
          .find((d) => d.name === name)
        let info: DatabaseInfo
        if (existing && !safe) {
          skipped = true
          continue
        }
        if (existing) {
          await this.db().recreate(existing.id)
          info = existing
        } else {
          info = await this.createDatabase(id, name)
          this.logRenamed(id, name, info.name)
        }
        await this.db().import(info, dumpFile)
      } catch (err) {
        failed++
        this.log(id, `[Blockhost] Database ${name} couldn't be restored: ${(err as Error).message}`)
      }
    }
    if (skipped) {
      this.log(
        id,
        '[Blockhost] Skipped restoring databases because no safety backup could be taken first.'
      )
    }
    if (failed > 0) {
      throw new AppError(
        'DB_RESTORE_PARTIAL',
        "Some databases couldn't be restored. The backup taken just before restoring can undo this."
      )
    }
  }

  private logRenamed(serverId: string, from: string, to: string): void {
    if (from === to) return
    this.log(
      serverId,
      `[Blockhost] Database ${from} was restored as ${to} — update your plugin configs.`
    )
  }

  private log(serverId: string, line: string): void {
    this.deps.processes.appendLog(serverId, line)
  }

  private db(): BackupDatabases {
    if (!this.deps.databases) {
      throw new AppError('DB_UNAVAILABLE', 'Databases are not available')
    }
    return this.deps.databases
  }

  /** Extracts the named dumps into a temporary folder for `fn`, removed afterwards. */
  private async withDumps<T>(
    zip: string,
    names: string[],
    fn: (dumps: Record<string, string>) => Promise<T>
  ): Promise<T> {
    if (names.length === 0) return fn({})
    this.db()
    const tmp = await mkdtemp(join(tmpdir(), 'blockhost-db-'))
    try {
      return await fn(await extractDatabases(zip, names, tmp))
    } finally {
      await rm(tmp, RM_OPTS).catch(() => {})
    }
  }

  /** Creates `name` for the server, or `name_2`, `name_3`… when it is taken. */
  private async createDatabase(serverId: string, name: string): Promise<DatabaseInfo> {
    for (let n = 1; ; n++) {
      const tag = n === 1 ? '' : `_${n}`
      try {
        return await this.db().createNamed(serverId, `${name.slice(0, 64 - tag.length)}${tag}`)
      } catch (err) {
        if (!(err instanceof AppError && err.code === 'DB_EXISTS') || n >= 20) throw err
      }
    }
  }

  /** Best-effort: removes what we extracted, but never a folder the user already had. */
  private async cleanupRestored(dir: string, existed: boolean): Promise<void> {
    try {
      if (!existed) {
        await rm(dir, RM_OPTS)
        return
      }
      for (const name of await readdir(dir)) await rm(join(dir, name), RM_OPTS)
    } catch {
      // Keep the original error.
    }
  }

  async delete(id: string, file: string): Promise<void> {
    if (this.busy.has(id)) {
      throw new AppError('BUSY', 'Wait for the current backup or restore to finish')
    }
    await rm(await this.filePath(id, file), { force: true })
    this.deps.emitChanged({ serverId: id })
  }

  /** Removes the server's whole backup folder (used when the server is deleted). */
  async deleteAll(id: string): Promise<void> {
    await rm(this.dirFor(id), RM_OPTS)
    this.failures.delete(id)
  }

  /** Startup cleanup after a crash: finish or undo half-done restores, drop partial zips. */
  async recover(): Promise<void> {
    for (const rec of this.deps.store.list()) {
      const old = `${rec.dir}${OLD_SUFFIX}`
      try {
        if (!(await pathExists(rec.dir)) && (await pathExists(old))) await rename(old, rec.dir)
        await rm(`${rec.dir}${STAGING_SUFFIX}`, RM_OPTS)
        await rm(old, RM_OPTS)
      } catch {
        // Locked; try again next start.
      }
    }
    const root = this.location().dir
    let ids: string[]
    try {
      ids = await readdir(root)
    } catch {
      return
    }
    for (const id of ids) {
      let names: string[]
      try {
        names = await readdir(join(root, id))
      } catch {
        continue
      }
      for (const name of names) {
        if (name.endsWith('.zip.partial'))
          await rm(join(root, id, name), { force: true }).catch(() => {})
      }
    }
  }

  /** Fed every console batch; resolves pending save handshakes. */
  onLog(event: ServerLogEvent): void {
    if (!event.lines.some((line) => SAVED_PATTERN.test(line))) return
    for (const waiter of [...this.waiters]) {
      if (waiter.serverId === event.serverId) waiter.resolve()
    }
  }

  private async withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    if (this.busy.has(id)) {
      throw new AppError(
        'BUSY',
        'A backup, restore or version change is already running for this server'
      )
    }
    this.busy.add(id)
    try {
      return await fn()
    } finally {
      this.busy.delete(id)
    }
  }

  /** `withLock` for restores, which also hold off quitting. */
  private async restoring<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const job = this.withLock(id, fn)
    this.restores.add(job)
    try {
      return await job
    } finally {
      this.restores.delete(job)
    }
  }

  /** Makes one backup; the caller holds the lock. */
  private async backup(id: string, kind: BackupKind): Promise<BackupInfo> {
    const rec = this.deps.store.get(id)
    const { processes } = this.deps
    const live = processes.isActive(id)
    if (live && processes.status(id) !== 'running') {
      throw new AppError(
        'SERVER_BUSY',
        'Wait for the server to finish starting or stopping before backing up'
      )
    }
    let savingOff = false
    const save = live ? this.waitForSave(id) : null
    try {
      if (save) {
        processes.sendCommand(id, 'save-off')
        savingOff = true
        processes.sendCommand(id, 'save-all flush')
        await save.done
      }
      return await this.writeZip(rec, kind)
    } finally {
      save?.cancel()
      if (savingOff && processes.isActive(id)) {
        try {
          processes.sendCommand(id, 'save-on')
        } catch {
          // The server stopped in the meantime; nothing to turn back on.
        }
      }
    }
  }

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))()
  }

  private async writeZip(rec: ServerRecord, kind: BackupKind): Promise<BackupInfo> {
    const dir = this.dirFor(rec.id)
    let date = this.now()
    let file = backupFileName(date, kind)
    while (await pathExists(join(dir, file))) {
      date = new Date(date.getTime() + 1000)
      file = backupFileName(date, kind)
    }
    const createdAt = parseBackupFileName(file)!.createdAt
    const meta: BackupMeta = {
      version: 1,
      createdAt,
      kind,
      server: {
        name: rec.name,
        type: rec.type,
        mcVersion: rec.mcVersion,
        ...(rec.build ? { build: rec.build } : {}),
        ramMb: rec.ramMb,
        jvmArgs: rec.jvmArgs,
        ...(rec.launch ? { launch: rec.launch } : {}),
        port: rec.port
      }
    }
    const path = join(dir, file)
    // Only a server that has databases ever reaches the database engine.
    const dbs = this.deps.databases?.list(rec.id) ?? []
    const tmp = dbs.length > 0 ? await mkdtemp(join(tmpdir(), 'blockhost-db-')) : null
    try {
      const extra: ExtraFile[] = []
      for (const db of dbs) {
        const dump = join(tmp!, `${db.name}.sql`)
        await this.db().dump(db.name, dump)
        extra.push({ name: `${DATABASES_DIR}/${db.name}.sql`, path: dump })
      }
      if (dbs.length > 0) meta.databases = dbs.map((d) => d.name)
      await zipFolder(rec.dir, path, {
        meta,
        extra,
        onProgress: (percent) => this.deps.emitProgress({ serverId: rec.id, op: 'backup', percent })
      })
    } finally {
      if (tmp) await rm(tmp, RM_OPTS).catch(() => {})
    }
    this.deps.emitChanged({ serverId: rec.id })
    return { file, kind, createdAt, bytes: (await stat(path)).size }
  }

  private async prune(id: string): Promise<void> {
    const { keep } = this.deps.store.get(id).backup ?? DEFAULT_BACKUP_SETTINGS
    const dir = this.dirFor(id)
    const old = pickPruned(await listBackups(dir), keep)
    for (const backup of old) await rm(join(dir, backup.file), { force: true })
    if (old.length > 0) this.deps.emitChanged({ serverId: id })
  }

  private waitForSave(id: string): { done: Promise<void>; cancel: () => void } {
    let cancel = (): void => {}
    const done = new Promise<void>((resolve, reject) => {
      const waiter: SaveWaiter = {
        serverId: id,
        resolve: () => {
          cancel()
          resolve()
        }
      }
      const timer = setTimeout(() => {
        cancel()
        reject(
          new AppError(
            'SAVE_TIMEOUT',
            'The server did not confirm saving the world within 60 seconds. Try again, or stop the server and back up.'
          )
        )
      }, this.deps.saveTimeoutMs ?? SAVE_TIMEOUT_MS)
      cancel = () => {
        clearTimeout(timer)
        this.waiters.delete(waiter)
      }
      this.waiters.add(waiter)
    })
    done.catch(() => {}) // awaited by the caller; avoid unhandled rejections if it bails early
    return { done, cancel: () => cancel() }
  }
}

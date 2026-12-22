import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  TYPES_WITH_BUILDS,
  type BackupInfo,
  type ContentUpdateAllResult,
  type LaunchSpec,
  type ServerRecord,
  type ServerType,
  type UpgradeInput,
  type UpgradeOptions,
  type UpgradeProgress,
  type UpgradeResult,
  type UpgradeStep,
  type VersionInfo
} from '../../shared/types'
import { AppError } from '../errors'
import type { JavaResolver } from '../java/resolver'
import type { ServerProvider } from '../providers/types'
import { pathExists } from '../util/fs'
import { compareMcVersions } from '../util/mcVersion'
import type { ServerStore } from './store'

const STAGING_SUFFIX = '.blockhost-upgrading'
const PREVIOUS_SUFFIX = '.blockhost-previous'
const JOURNAL = 'upgrade.json'
/** Where replaced files wait inside the previous folder, apart from the journal. */
const FILES = 'files'
const RM_OPTS = { recursive: true, force: true, maxRetries: 3, retryDelay: 200 } as const
/** What Windows reports when another program holds a file. */
const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES'])
/** Written by the Forge and NeoForge installers but meant for the user to edit. */
const KEEP_USERS = new Set(['user_jvm_args.txt'])

type Installed = Pick<ServerRecord, 'mcVersion' | 'build' | 'launch'>

interface Journal {
  from: Installed
  to: Installed
  /** Names that replace nothing, so an undo takes them out again. */
  added: string[]
}

export interface UpgraderDeps {
  store: Pick<ServerStore, 'get' | 'list' | 'update'>
  providers: Record<ServerType, ServerProvider>
  java: Pick<JavaResolver, 'forInstall' | 'requiredMajor'>
  probeJava: (javaPath: string) => Promise<number | null>
  isActive: (id: string) => boolean
  /** Runs `fn` with the server locked against starts, backups and quitting. */
  exclusive: <T>(
    id: string,
    fn: (backup: () => Promise<Pick<BackupInfo, 'file'>>) => Promise<T>
  ) => Promise<T>
  content: {
    updateAll(id: string): Promise<ContentUpdateAllResult>
    setEnabled(id: string, fileName: string, enabled: boolean): Promise<void>
  }
  emit: (event: UpgradeProgress) => void
}

/** "26.4" and "1.21.4", but not week-named snapshots like "25w14a", which don't compare. */
const isNumbered = (version: string): boolean => /^\d+\.\d+/.test(version)

/**
 * The versions a server on `current` may move up to. Sources list newest first, which places
 * snapshots and pre-releases; the numbers guard against old lines that were patched later.
 */
export function newerVersions(list: VersionInfo[], current: string): VersionInfo[] {
  const at = list.findIndex((v) => v.id === current)
  if (at < 0) {
    if (!isNumbered(current)) return []
    return list.filter((v) => isNumbered(v.id) && compareMcVersions(v.id, current) > 0)
  }
  return list
    .slice(0, at)
    .filter(
      (v) => !isNumbered(v.id) || !isNumbered(current) || compareMcVersions(v.id, current) >= 0
    )
}

const installed = (rec: Installed): Installed => ({
  mcVersion: rec.mcVersion,
  build: rec.build,
  launch: rec.launch
})
const same = (a: Installed, b: Installed): boolean =>
  JSON.stringify(installed(a)) === JSON.stringify(installed(b))

/** The jar a server is launched from, when it sits directly in the server folder. */
function launchJar(launch: LaunchSpec | undefined): string | null {
  const jar = launch?.args[(launch?.args.indexOf('-jar') ?? -1) + 1]
  return launch?.args.includes('-jar') && jar && basename(jar) === jar ? jar : null
}

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * Moves an installed server to a newer Minecraft version. The new files are prepared in a
 * folder beside the server and only swapped in after a full backup, so a failure at any point
 * leaves the server as it was.
 */
export class ServerUpgrader {
  private readonly deps: UpgraderDeps

  constructor(deps: UpgraderDeps) {
    this.deps = deps
  }

  async options(id: string): Promise<UpgradeOptions> {
    const rec = this.deps.store.get(id)
    const [list, refresh] = await Promise.all([
      this.deps.providers[rec.type].listVersions(),
      this.refreshFor(rec).catch(() => null)
    ])
    return { versions: newerVersions(list, rec.mcVersion), refresh }
  }

  upgrade(id: string, input: UpgradeInput): Promise<UpgradeResult> {
    return this.deps.exclusive(id, async (backup) => {
      const rec = this.deps.store.get(id)
      if (this.deps.isActive(id))
        throw new AppError('SERVER_RUNNING', 'Stop the server before changing its version')
      if (rec.installState !== 'ready')
        throw new AppError('NOT_INSTALLED', 'This server has not finished installing')

      const build = await this.targetBuild(rec, input.mcVersion)
      await this.checkJava(rec, input.mcVersion)

      const staging = `${rec.dir}${STAGING_SUFFIX}`
      let backupFile: string
      try {
        await rm(staging, RM_OPTS)
        await mkdir(staging, { recursive: true })
        const launch = await this.prepare(rec, input.mcVersion, build, staging)
        this.report(id, 'backup', 'Backing up the server')
        backupFile = (await backup()).file
        this.report(id, 'files', 'Switching to the new version')
        await this.swap(rec, staging, { mcVersion: input.mcVersion, build, launch })
      } finally {
        await rm(staging, RM_OPTS).catch(() => {})
      }
      return { backupFile, plugins: await this.plugins(id, input) }
    })
  }

  /** Startup cleanup: undoes a swap that was cut off, drops leftovers of a finished one. */
  async recover(): Promise<void> {
    for (const rec of this.deps.store.list()) {
      try {
        const previous = `${rec.dir}${PREVIOUS_SUFFIX}`
        if (await pathExists(previous)) {
          const text = await readFile(join(previous, JOURNAL), 'utf8').catch(() => null)
          // No journal means nothing had been moved yet.
          if (text !== null) {
            const journal = JSON.parse(text) as Journal
            const finished = same(rec, journal.to) && !same(journal.from, journal.to)
            if (!finished) await this.undo(rec.dir, previous, journal)
          }
          await rm(previous, RM_OPTS)
        }
        await rm(`${rec.dir}${STAGING_SUFFIX}`, RM_OPTS)
      } catch (err) {
        console.warn('Blockhost: could not clean up a version change', err)
      }
    }
  }

  /** A newer build of the version the server is already on, or null when there is none. */
  private async refreshFor(rec: ServerRecord): Promise<UpgradeOptions['refresh']> {
    if (rec.type === 'vanilla') return null
    // Mod loaders have no build list; reinstalling fetches the newest loader.
    if (!TYPES_WITH_BUILDS.includes(rec.type)) return {}
    const newest = await this.newestBuild(rec.type, rec.mcVersion)
    if (!newest) return null
    return rec.build !== undefined && Number(rec.build) >= Number(newest) ? null : { build: newest }
  }

  private async newestBuild(type: ServerType, version: string): Promise<string | undefined> {
    const builds = (await this.deps.providers[type].listBuilds?.(version)) ?? []
    return (builds.find((b) => b.stable) ?? builds[0])?.id
  }

  /** Checks the version is one `options` would offer and picks its build. */
  private async targetBuild(rec: ServerRecord, version: string): Promise<string | undefined> {
    if (version === rec.mcVersion) {
      const refresh = await this.refreshFor(rec)
      if (!refresh)
        throw new AppError('VERSION_NOT_NEWER', 'This server already has the newest build')
      return refresh.build
    }
    const list = await this.deps.providers[rec.type].listVersions()
    if (!newerVersions(list, rec.mcVersion).some((v) => v.id === version)) {
      throw new AppError(
        'VERSION_NOT_NEWER',
        `${version} is not a newer version than ${rec.mcVersion}`
      )
    }
    return TYPES_WITH_BUILDS.includes(rec.type) ? this.newestBuild(rec.type, version) : undefined
  }

  private async checkJava(rec: ServerRecord, version: string): Promise<void> {
    if (!rec.javaPath) return
    const [major, required] = await Promise.all([
      this.deps.probeJava(rec.javaPath),
      this.deps.java.requiredMajor(version)
    ])
    if (major !== null && major >= required) return
    throw new AppError(
      'JAVA_TOO_OLD',
      `Minecraft ${version} needs Java ${required}, but this server is set to use ${
        major === null ? 'a Java that no longer works' : `Java ${major}`
      }. Switch it to automatic Java under Performance in Settings first.`
    )
  }

  private async prepare(
    rec: ServerRecord,
    version: string,
    build: string | undefined,
    dir: string
  ): Promise<LaunchSpec> {
    const { id } = rec
    const provider = this.deps.providers[rec.type]
    this.report(id, 'java', 'Checking Java')
    const javaPath = await this.deps.java.forInstall({ ...rec, mcVersion: version }, (percent) =>
      this.report(id, 'java', 'Downloading Java', percent)
    )
    const downloading = `Downloading ${provider.label} ${version}`
    this.report(id, 'download', downloading)
    return provider.install({
      dir,
      version,
      build,
      javaPath,
      onLog: () => {},
      onProgress: (percent) => this.report(id, 'download', downloading, percent)
    })
  }

  /** Moves the prepared files in, keeping what they replace until the change is recorded. */
  private async swap(rec: ServerRecord, staging: string, to: Installed): Promise<void> {
    const previous = `${rec.dir}${PREVIOUS_SUFFIX}`
    await rm(previous, RM_OPTS)
    const names: string[] = []
    for (const name of await readdir(staging)) {
      if (KEEP_USERS.has(name) && (await pathExists(join(rec.dir, name)))) continue
      names.push(name)
    }
    const oldJar = launchJar(rec.launch)
    const retired = oldJar && !names.includes(oldJar) ? [oldJar] : []
    const added: string[] = []
    for (const name of names) if (!(await pathExists(join(rec.dir, name)))) added.push(name)
    const journal: Journal = { from: installed(rec), to, added }
    await mkdir(join(previous, FILES), { recursive: true })
    await writeFile(join(previous, JOURNAL), JSON.stringify(journal))
    try {
      for (const name of [...names, ...retired]) {
        const current = join(rec.dir, name)
        if (await pathExists(current)) await rename(current, join(previous, FILES, name))
        if (names.includes(name)) await rename(join(staging, name), current)
      }
      await this.deps.store.update(rec.id, to)
    } catch (err) {
      await this.rollBack(rec, previous, journal)
      if (LOCKED.has((err as NodeJS.ErrnoException).code ?? '')) {
        throw new AppError(
          'FILES_LOCKED',
          'Another program is using the server folder, so nothing was changed. Close it and try again.'
        )
      }
      throw err
    }
    await rm(previous, RM_OPTS).catch(() => {})
  }

  private async rollBack(rec: ServerRecord, previous: string, journal: Journal): Promise<void> {
    await this.undo(rec.dir, previous, journal)
    // The store changes its record in memory before saving it.
    if (!same(this.deps.store.get(rec.id), journal.from))
      await this.deps.store.update(rec.id, journal.from).catch(() => {})
    await rm(previous, RM_OPTS).catch(() => {})
  }

  /** Puts replaced files back and removes added ones that replaced nothing. */
  private async undo(dir: string, previous: string, journal: Journal): Promise<void> {
    const kept = await readdir(join(previous, FILES)).catch((): string[] => [])
    const untouched = await readdir(`${dir}${STAGING_SUFFIX}`).catch((): string[] => [])
    for (const name of journal.added) {
      if (!untouched.includes(name)) await rm(join(dir, name), RM_OPTS)
    }
    // Only what is still set aside: an earlier undo may have put the rest back already.
    for (const name of kept) {
      await rm(join(dir, name), RM_OPTS)
      await rename(join(previous, FILES, name), join(dir, name))
    }
  }

  private async plugins(id: string, input: UpgradeInput): Promise<ContentUpdateAllResult> {
    const result: ContentUpdateAllResult = { updated: [], failed: [] }
    if (input.updatePlugins || input.disable.length > 0)
      this.report(id, 'plugins', 'Updating plugins and mods')
    for (const fileName of input.disable) {
      try {
        await this.deps.content.setEnabled(id, fileName, false)
      } catch (err) {
        result.failed.push({ title: fileName, message: message(err) })
      }
    }
    if (!input.updatePlugins) return result
    try {
      const { updated, failed } = await this.deps.content.updateAll(id)
      result.updated.push(...updated)
      result.failed.push(...failed)
    } catch (err) {
      result.failed.push({ title: 'Plugin updates', message: message(err) })
    }
    return result
  }

  private report(serverId: string, step: UpgradeStep, text: string, percent?: number): void {
    this.deps.emit({ serverId, step, message: text, ...(percent === undefined ? {} : { percent }) })
  }
}

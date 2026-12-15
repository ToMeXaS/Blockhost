import { randomUUID } from 'node:crypto'
import { stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { ImportInspection, ImportServerInput, ServerRecord } from '../../shared/types'
import { AppError } from '../errors'
import { parseMcVersion } from '../util/mcVersion'
import { inspectServerDir } from './importDetect'
import { eulaText, overlapsPath } from './installer'
import type { ServerStore } from './store'

export interface ServerImporterDeps {
  store: ServerStore
  /** Blockhost's own folders, which can never be imported as a server. */
  reservedDirs: { serversDir: string; dataDir: string }
  newId?: () => string
  now?: () => Date
}

const normalise = (dir: string): string => resolve(dir).toLowerCase()

/** True when `inner` is `outer` itself or lies inside it. */
function isWithin(inner: string, outer: string): boolean {
  const rel = relative(normalise(outer), normalise(inner))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** Registers an existing server folder in place, without copying or changing its files. */
export class ServerImporter {
  private readonly deps: ServerImporterDeps
  private readonly approved = new Set<string>()

  constructor(deps: ServerImporterDeps) {
    this.deps = deps
  }

  /** Marks a folder as chosen through the folder picker. Lasts for the app session. */
  approve(dir: string): void {
    this.approved.add(normalise(dir))
  }

  async inspect(dir: string): Promise<ImportInspection> {
    if (!this.approved.has(normalise(dir))) {
      throw new AppError('DIR_NOT_APPROVED', 'Choose the folder with the Browse button')
    }
    const path = resolve(dir)
    const info = await stat(path).catch(() => null)
    if (!info?.isDirectory()) throw new AppError('DIR_MISSING', 'That folder does not exist')
    const { serversDir, dataDir } = this.deps.reservedDirs
    // The servers folder itself (or a parent of it) is reserved; server subfolders inside it are fine.
    const reserved =
      isWithin(serversDir, path) || isWithin(dataDir, path) || isWithin(path, dataDir)
    if (reserved) {
      throw new AppError(
        'DIR_RESERVED',
        "This is one of Blockhost's own folders. Choose a server folder instead."
      )
    }
    if (this.deps.store.list().some((s) => overlapsPath(s.dir, path))) {
      throw new AppError('DIR_IN_USE', 'Another server already uses this folder')
    }
    return { ...(await inspectServerDir(path)), dir: path }
  }

  async import(input: ImportServerInput): Promise<ServerRecord> {
    const inspection = await this.inspect(input.dir)
    if (!inspection.launch) {
      throw new AppError('NOT_A_SERVER', 'No server jar was found in this folder')
    }
    const name = input.name.trim()
    if (this.deps.store.list().some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      throw new AppError('NAME_TAKEN', `A server named "${name}" already exists`)
    }
    if (parseMcVersion(input.mcVersion.trim()) === null) {
      throw new AppError('VERSION_INVALID', 'Enter a Minecraft version like 1.21.4.')
    }
    const now = (this.deps.now ?? (() => new Date()))()
    if (!inspection.eulaAccepted) {
      if (!input.eulaAccepted) {
        throw new AppError('EULA_REQUIRED', 'You must accept the Minecraft EULA')
      }
      await writeFile(join(inspection.dir, 'eula.txt'), eulaText(now))
    }
    const rec: ServerRecord = {
      id: (this.deps.newId ?? randomUUID)(),
      name,
      type: input.type,
      mcVersion: input.mcVersion,
      dir: inspection.dir,
      ramMb: input.ramMb,
      port: inspection.port,
      jvmArgs: [],
      launch: inspection.launch,
      installState: 'ready',
      imported: true,
      createdAt: now.toISOString()
    }
    await this.deps.store.add(rec)
    return rec
  }
}

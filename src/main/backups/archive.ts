import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { Transform, type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type yauzl from 'yauzl'
import yazl from 'yazl'
import { z } from 'zod'
import type { BackupMeta } from '../../shared/types'
import { IDENT_RE } from '../db/names'
import { AppError } from '../errors'
import {
  buildSchema,
  jvmArgSchema,
  nameSchema,
  portSchema,
  ramSchema,
  serverTypeSchema,
  versionSchema
} from '../schemas'
import { eachEntry, openEntry, openZip } from '../util/zip'

export const META_FILE = 'blockhost-backup.json'
/** Reserved top-level zip folder holding database dumps (`<name>.sql`), like META_FILE. */
export const DATABASES_DIR = 'blockhost-databases'

const EXCLUDED_TOP = new Set(['logs', 'crash-reports', 'cache'])

/** True for paths (relative, `/`-separated) that never go into a backup. */
export function isExcluded(rel: string): boolean {
  const parts = rel.split('/')
  return (
    EXCLUDED_TOP.has(parts[0].toLowerCase()) ||
    parts[parts.length - 1].toLowerCase() === 'session.lock'
  )
}

/** Where a zip entry may be written; throws for names that would land outside `root`. */
export function safeTarget(root: string, name: string): string {
  const base = resolve(root)
  const unsafe = new AppError('BACKUP_INVALID', `Unsafe path in backup: ${name}`)
  if (name.includes('\\') || name.startsWith('/') || /^[A-Za-z]:/.test(name)) throw unsafe
  const target = resolve(base, name)
  if (target !== base && !target.startsWith(base + sep)) throw unsafe
  return target
}

/** Calls `onProgress` with whole percentages, once per change. */
function reporter(onProgress?: (percent: number) => void): (fraction: number) => void {
  let last = -1
  return (fraction) => {
    const percent = Math.min(100, Math.floor(fraction * 100))
    if (percent === last) return
    last = percent
    onProgress?.(percent)
  }
}

interface WalkEntry {
  rel: string
  abs: string
  size: number
  mtime: Date
  dir: boolean
}

/** True for zip entries that belong to the database dumps rather than the server folder. */
function isDatabaseEntry(name: string): boolean {
  return name.split('/')[0].toLowerCase() === DATABASES_DIR
}

/** Regular files and empty folders under `root`. Skips symlinks/junctions and exclusions. */
async function walk(
  root: string,
  rel: string,
  out: WalkEntry[],
  skip: (rel: string) => boolean
): Promise<void> {
  const abs = rel ? join(root, rel) : root
  const entries = await readdir(abs, { withFileTypes: true })
  if (rel && entries.length === 0) {
    out.push({ rel, abs, size: 0, mtime: (await lstat(abs)).mtime, dir: true })
  }
  for (const entry of entries) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name
    if (isExcluded(childRel) || skip(childRel)) continue
    if (entry.isDirectory()) await walk(root, childRel, out, skip)
    else if (entry.isFile()) {
      const childAbs = join(root, childRel)
      const stats = await lstat(childAbs)
      out.push({ rel: childRel, abs: childAbs, size: stats.size, mtime: stats.mtime, dir: false })
    }
  }
}

export interface ExtraFile {
  /** Entry name inside the zip, `/`-separated. */
  name: string
  path: string
}

/**
 * Zips `src` into `dest` (via `dest.partial`, renamed when complete). `extra` files are added
 * under their own names; when there are any, a server folder using the reserved
 * `blockhost-databases` name is left out so it can't mix with the dumps.
 */
export async function zipFolder(
  src: string,
  dest: string,
  opts: { meta: BackupMeta; extra?: ExtraFile[]; onProgress?: (percent: number) => void }
): Promise<void> {
  const partial = `${dest}.partial`
  await mkdir(dirname(dest), { recursive: true })
  let zip: yazl.ZipFile | undefined
  try {
    const entries: WalkEntry[] = []
    const extra = opts.extra ?? []
    await walk(src, '', entries, extra.length > 0 ? isDatabaseEntry : () => false)
    for (const file of extra) {
      const stats = await stat(file.path)
      entries.push({
        rel: file.name,
        abs: file.path,
        size: stats.size,
        mtime: stats.mtime,
        dir: false
      })
    }
    const total = entries.reduce((sum, e) => sum + e.size, 0)
    const report = reporter(opts.onProgress)
    let done = 0

    zip = new yazl.ZipFile()
    const output = zip.outputStream as Readable
    zip.on('error', (err: Error) => output.destroy(err))
    for (const entry of entries) {
      if (entry.dir) {
        zip.addEmptyDirectory(entry.rel, { mtime: entry.mtime })
        continue
      }
      zip.addReadStreamLazy(entry.rel, { mtime: entry.mtime }, (cb) => {
        const counter = new Transform({
          transform(chunk: Buffer, _encoding, next) {
            done += chunk.length
            report(total === 0 ? 1 : done / total)
            next(null, chunk)
          }
        })
        const input = createReadStream(entry.abs)
        input.on('error', (err) =>
          counter.destroy(
            new AppError('BACKUP_READ', `Could not read ${entry.rel}: ${err.message}`)
          )
        )
        cb(null, input.pipe(counter))
      })
    }
    zip.addBuffer(Buffer.from(JSON.stringify(opts.meta, null, 2)), META_FILE)
    zip.end()
    await pipeline(zip.outputStream, createWriteStream(partial))
    report(1)
    await rename(partial, dest)
  } catch (err) {
    ;(zip?.outputStream as Readable | undefined)?.destroy()
    await rm(partial, { force: true })
    throw err
  }
}

/**
 * Extracts `zipPath` into `destDir`, skipping the metadata file and, with `skipDatabases`
 * (backups whose metadata lists databases), the `blockhost-databases/` dumps.
 */
export async function unzipTo(
  zipPath: string,
  destDir: string,
  onProgress?: (percent: number) => void,
  opts: { skipDatabases?: boolean } = {}
): Promise<void> {
  const root = resolve(destDir)
  await mkdir(root, { recursive: true })
  const zip = await openZip(zipPath)
  const report = reporter(onProgress)
  try {
    let done = 0
    for await (const entry of eachEntry(zip)) {
      done++
      const skip =
        entry.fileName === META_FILE || (opts.skipDatabases && isDatabaseEntry(entry.fileName))
      if (!skip) {
        const target = safeTarget(root, entry.fileName)
        if (entry.fileName.endsWith('/')) {
          await mkdir(target, { recursive: true })
        } else {
          await mkdir(dirname(target), { recursive: true })
          await pipeline(await openEntry(zip, entry), createWriteStream(target))
        }
      }
      report(done / Math.max(1, zip.entryCount))
    }
    report(1)
  } finally {
    zip.close()
  }
}

/**
 * Extracts the dumps of `names` (`blockhost-databases/<name>.sql`) into `destDir`.
 * Returns each name's file; throws if one is missing.
 */
export async function extractDatabases(
  zipPath: string,
  names: string[],
  destDir: string
): Promise<Record<string, string>> {
  for (const name of names) {
    if (!IDENT_RE.test(name)) {
      throw new AppError('BACKUP_INVALID', `Invalid database name in backup: ${name}`)
    }
  }
  const wanted = new Set(names)
  const found: Record<string, string> = {}
  await mkdir(destDir, { recursive: true })
  const zip = await openZip(zipPath)
  try {
    for await (const entry of eachEntry(zip)) {
      const match = /^blockhost-databases\/([a-z0-9_]{1,64})\.sql$/.exec(entry.fileName)
      if (!match || !wanted.has(match[1]) || found[match[1]]) continue
      const target = join(destDir, `${match[1]}.sql`)
      await pipeline(await openEntry(zip, entry), createWriteStream(target))
      found[match[1]] = target
    }
  } finally {
    zip.close()
  }
  const missing = names.filter((n) => !found[n])
  if (missing.length > 0) {
    throw new AppError(
      'BACKUP_INVALID',
      `The backup is missing the database dump for ${missing.join(', ')}`
    )
  }
  return found
}

const metaSchema = z.object({
  version: z.literal(1),
  createdAt: z.string(),
  kind: z.enum(['manual', 'auto', 'pre-restore', 'pre-update']),
  server: z.object({
    name: nameSchema,
    type: serverTypeSchema,
    mcVersion: versionSchema,
    build: buildSchema.optional(),
    ramMb: ramSchema,
    jvmArgs: z.array(jvmArgSchema).max(50),
    launch: z.object({ args: z.array(z.string()) }).optional(),
    port: portSchema
  }),
  databases: z.array(z.string().regex(IDENT_RE)).max(100).optional()
})

/** The zip's blockhost-backup.json, or null if it is missing, invalid or the file isn't a zip. */
export async function readMeta(zipPath: string): Promise<BackupMeta | null> {
  let zip: yauzl.ZipFile
  try {
    zip = await openZip(zipPath)
  } catch {
    return null
  }
  try {
    for await (const entry of eachEntry(zip)) {
      if (entry.fileName !== META_FILE) continue
      const chunks: Buffer[] = []
      for await (const chunk of await openEntry(zip, entry)) chunks.push(chunk as Buffer)
      const parsed = metaSchema.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      return parsed.success ? parsed.data : null
    }
    return null
  } catch {
    return null
  } finally {
    zip.close()
  }
}

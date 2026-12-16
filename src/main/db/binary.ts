import { existsSync, readFileSync } from 'node:fs'
import { readdir, rename, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { AppError } from '../errors'
import type { DownloadFn } from '../net/download'
import type { HttpClient } from '../net/http'
import { pathExists, writeFileAtomic } from '../util/fs'

export const MARIADB_SERIES = '11.4'

export interface MariaDbRelease {
  version: string
  url: string
  sha256: string
  fileName: string
}

/** Used when the MariaDB REST API is unreachable. sha256 is from the release's sha256sums.txt. */
export const PINNED_RELEASE: MariaDbRelease = {
  version: '11.4.14',
  url: 'https://downloads.mariadb.org/rest-api/mariadb/11.4.14/mariadb-11.4.14-winx64.zip',
  sha256: '9d9b410eb7b65f6616f29d933d76ee90cf7af4ba179a2d437e0f09f5bf6650df',
  fileName: 'mariadb-11.4.14-winx64.zip'
}

interface ApiFile {
  file_name: string
  os: string | null
  cpu: string | null
  checksum?: { sha256sum?: string | null }
  file_download_url: string
}

interface ApiResponse {
  releases?: Record<string, { files?: ApiFile[] }>
}

function isTrustedUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return (
      u.protocol === 'https:' &&
      (u.hostname.endsWith('.mariadb.org') || u.hostname.endsWith('.mariadb.com'))
    )
  } catch {
    return false
  }
}

function parseRelease(body: ApiResponse): MariaDbRelease | null {
  const [entry] = Object.entries(body.releases ?? {})
  if (!entry) return null
  const [version, release] = entry
  const file = release.files?.find(
    (f) => f.os === 'Windows' && f.cpu === 'x86_64' && f.file_name.endsWith('-winx64.zip')
  )
  const sha256 = file?.checksum?.sha256sum
  if (!file || !sha256 || !file.file_download_url) return null
  // The API reports plain http links; the same path is served over https.
  const url = file.file_download_url.replace(/^http:\/\//, 'https://')
  if (!isTrustedUrl(url)) return null
  const fileName = basename(file.file_name)
  if (!fileName.endsWith('-winx64.zip') || !/^[\w.-]+$/.test(version)) return null
  return { version, url, sha256, fileName }
}

export async function resolveRelease(http: HttpClient): Promise<MariaDbRelease> {
  try {
    const body = await http.getJson<ApiResponse>(
      `https://downloads.mariadb.org/rest-api/mariadb/${MARIADB_SERIES}/latest/`
    )
    return parseRelease(body) ?? PINNED_RELEASE
  } catch {
    return PINNED_RELEASE
  }
}

export type MariaDbExe =
  'mariadbd' | 'mariadb' | 'mariadb-dump' | 'mariadb-install-db' | 'mariadb-admin'

export interface MariaDbBinaryDeps {
  root: string
  http: HttpClient
  download: DownloadFn
  extractZip: (zip: string, dest: string) => Promise<void>
  rename?: typeof rename
}

const RETRYABLE_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])
const MAX_RENAME_ATTEMPTS = 5

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

async function renameWithRetry(renameFn: typeof rename, from: string, to: string): Promise<void> {
  for (let attempt = 1; attempt <= MAX_RENAME_ATTEMPTS; attempt++) {
    try {
      await renameFn(from, to)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? ''
      if (!RETRYABLE_CODES.has(code) || attempt === MAX_RENAME_ATTEMPTS) throw err
      await delay(50 * attempt)
    }
  }
}

/** Installs a portable MariaDB into `<root>/mariadb/<version>/`, tracked by `current.json`. */
export class MariaDbBinary {
  private readonly deps: MariaDbBinaryDeps
  private inflight: Promise<void> | null = null
  private readonly listeners = new Set<(percent: number) => void>()

  constructor(deps: MariaDbBinaryDeps) {
    this.deps = deps
  }

  private get base(): string {
    return join(this.deps.root, 'mariadb')
  }

  dir(): string | null {
    try {
      const { version } = JSON.parse(readFileSync(join(this.base, 'current.json'), 'utf8')) as {
        version?: string
      }
      if (!version) return null
      const dir = join(this.base, version)
      return existsSync(join(dir, 'bin', 'mariadbd.exe')) ? dir : null
    } catch {
      return null
    }
  }

  exe(name: MariaDbExe): string {
    const dir = this.dir()
    if (!dir) throw new AppError('DB_NOT_INSTALLED', 'The database engine is not installed')
    return join(dir, 'bin', `${name}.exe`)
  }

  async isInstalled(): Promise<boolean> {
    return this.dir() !== null
  }

  ensure(onProgress?: (percent: number) => void): Promise<void> {
    if (onProgress) this.listeners.add(onProgress)
    if (this.inflight) return this.inflight
    const job = this.install((p) => this.listeners.forEach((l) => l(p))).finally(() => {
      this.inflight = null
      this.listeners.clear()
    })
    this.inflight = job
    return job
  }

  private async install(onProgress?: (percent: number) => void): Promise<void> {
    if (await this.isInstalled()) return

    const release = await resolveRelease(this.deps.http)
    const zip = join(this.base, release.fileName)
    await this.deps.download({
      url: release.url,
      dest: zip,
      hash: { algo: 'sha256', value: release.sha256 },
      onProgress: (received, total) => {
        if (total) onProgress?.(Math.round((received / total) * 100))
      }
    })

    const staging = join(this.base, `${release.version}.staging`)
    const final = join(this.base, release.version)
    await rm(staging, { recursive: true, force: true })
    await this.deps.extractZip(zip, staging)
    // The zip holds one top-level folder such as "mariadb-11.4.14-winx64".
    const top = (await readdir(staging, { withFileTypes: true })).find((e) => e.isDirectory())?.name
    if (!top) throw new AppError('DB_EXTRACT', 'The database archive was empty')
    await rm(final, { recursive: true, force: true })
    await renameWithRetry(this.deps.rename ?? rename, join(staging, top), final)
    await rm(staging, { recursive: true, force: true })
    await rm(zip, { force: true })

    if (!(await pathExists(join(final, 'bin', 'mariadbd.exe')))) {
      throw new AppError('DB_EXTRACT', 'The database archive did not contain bin/mariadbd.exe')
    }
    await writeFileAtomic(
      join(this.base, 'current.json'),
      JSON.stringify({ version: release.version })
    )
  }
}

import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { AppError } from '../errors'
import { USER_AGENT } from './http'

export type HashAlgo = 'sha1' | 'sha256' | 'sha512' | 'md5'

export interface DownloadOptions {
  url: string
  dest: string
  hash?: { algo: HashAlgo; value: string }
  onProgress?: (received: number, total: number | undefined) => void
  retries?: number
  retryDelayMs?: number
  fetchImpl?: typeof fetch
  /** When set, the final URL (after redirects) must be on one of these hosts. */
  allowedHosts?: string[]
  /** The file must start with the zip magic bytes (every .jar does). */
  expectZip?: boolean
  /** The exact number of bytes the file must have. */
  expectedSize?: number
}

export type DownloadFn = (opts: DownloadOptions) => Promise<void>

const isLoopback = (url: URL): boolean =>
  url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)

/** Only https, before and after redirects. A server on this PC may be asked over http directly. */
function isSecure(requested: string, final: string): boolean {
  try {
    const from = new URL(requested)
    const to = new URL(final)
    if (isLoopback(from)) return isLoopback(to) || to.protocol === 'https:'
    return from.protocol === 'https:' && to.protocol === 'https:'
  } catch {
    return false
  }
}

const blocked = (dest: string, url: string): AppError =>
  new AppError('DOWNLOAD_BLOCKED', `Refusing to download ${basename(dest)} from ${url}`)

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export const downloadFile: DownloadFn = async (opts) => {
  const retries = opts.retries ?? 3
  const retryDelayMs = opts.retryDelayMs ?? 1000
  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(retryDelayMs * 2 ** (attempt - 1))
    try {
      await attemptDownload(opts)
      return
    } catch (err) {
      lastError = err
      await rm(`${opts.dest}.part`, { force: true })
      if (err instanceof AppError && err.code === 'DOWNLOAD_BLOCKED') throw err
    }
  }
  if (lastError instanceof AppError) throw lastError
  throw new AppError('DOWNLOAD_FAILED', `Download failed: ${(lastError as Error)?.message}`)
}

async function attemptDownload(opts: DownloadOptions): Promise<void> {
  if (!isSecure(opts.url, opts.url)) throw blocked(opts.dest, opts.url)
  const fetchImpl = opts.fetchImpl ?? fetch
  let res: Response
  try {
    res = await fetchImpl(opts.url, { headers: { 'User-Agent': USER_AGENT } })
  } catch (err) {
    throw new AppError('NETWORK', `Could not download ${opts.url}: ${(err as Error).message}`)
  }
  if (!res.ok || !res.body) {
    throw new AppError('HTTP', `Download of ${opts.url} failed with HTTP ${res.status}`)
  }

  const finalUrl = res.url || opts.url
  if (!isSecure(opts.url, finalUrl)) throw blocked(opts.dest, finalUrl)
  if (opts.allowedHosts) {
    let ok = false
    try {
      const u = new URL(finalUrl)
      ok = u.protocol === 'https:' && opts.allowedHosts.includes(u.hostname)
    } catch {
      ok = false
    }
    if (!ok) throw blocked(opts.dest, finalUrl)
  }

  const total = Number(res.headers.get('content-length')) || undefined
  const part = `${opts.dest}.part`
  const hash = opts.hash ? createHash(opts.hash.algo) : null
  let received = 0
  let head = Buffer.alloc(0)
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      received += chunk.length
      if (head.length < 4) head = Buffer.concat([head, chunk]).subarray(0, 4)
      hash?.update(chunk)
      opts.onProgress?.(received, total)
      callback(null, chunk)
    }
  })

  await mkdir(dirname(opts.dest), { recursive: true })
  await pipeline(
    Readable.fromWeb(res.body as unknown as WebReadableStream),
    meter,
    createWriteStream(part)
  )

  if (opts.expectZip && !head.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
    throw new AppError('DOWNLOAD_INVALID', `${basename(opts.dest)} is not a valid .jar file`)
  }
  if (opts.expectedSize !== undefined && received !== opts.expectedSize) {
    throw new AppError('DOWNLOAD_INVALID', `${basename(opts.dest)} has the wrong size`)
  }
  if (hash && opts.hash) {
    const actual = hash.digest('hex')
    if (actual.toLowerCase() !== opts.hash.value.toLowerCase()) {
      throw new AppError('HASH_MISMATCH', `Checksum mismatch for ${basename(opts.dest)}`)
    }
  }
  await rename(part, opts.dest)
}

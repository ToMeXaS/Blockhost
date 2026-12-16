import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { AppError } from '../errors'
import type { DownloadFn } from '../net/download'
import type { HttpClient } from '../net/http'
import { fakeDownload, fakeHttp, tempDir } from '../test-utils'
import { pathExists } from '../util/fs'
import fixture from './fixtures/mariadb-latest.json'
import { MARIADB_SERIES, MariaDbBinary, PINNED_RELEASE, resolveRelease } from './binary'

const API = `https://downloads.mariadb.org/rest-api/mariadb/${MARIADB_SERIES}/latest/`

async function setup(http: HttpClient = fakeHttp({ [API]: fixture })) {
  const root = await tempDir()
  const dl = fakeDownload()
  const extractZip = vi.fn(async (_zip: string, dest: string) => {
    const bin = join(dest, 'mariadb-11.4.14-winx64', 'bin')
    await mkdir(bin, { recursive: true })
    await writeFile(join(bin, 'mariadbd.exe'), '')
  })
  const binary = new MariaDbBinary({ root, http, download: dl.fn, extractZip })
  return { root, dl, extractZip, binary }
}

describe('resolveRelease', () => {
  it('parses the real API response', async () => {
    const release = await resolveRelease(fakeHttp({ [API]: fixture }))
    expect(release).toEqual({
      version: '11.4.14',
      url: 'https://downloads.mariadb.org/rest-api/mariadb/11.4.14/mariadb-11.4.14-winx64.zip',
      sha256: '9d9b410eb7b65f6616f29d933d76ee90cf7af4ba179a2d437e0f09f5bf6650df',
      fileName: 'mariadb-11.4.14-winx64.zip'
    })
  })

  it('falls back to the pinned release on http errors', async () => {
    const http: HttpClient = {
      getJson: () => Promise.reject(new AppError('NETWORK', 'offline')),
      getText: () => Promise.reject(new AppError('NETWORK', 'offline'))
    }
    expect(await resolveRelease(http)).toEqual(PINNED_RELEASE)
  })

  it('falls back when no Windows zip is listed', async () => {
    const http = fakeHttp({ [API]: { releases: { '11.4.99': { files: [] } } } })
    expect(await resolveRelease(http)).toEqual(PINNED_RELEASE)
  })
})

describe('resolveRelease url trust', () => {
  const withUrl = (url: string, fileName = 'mariadb-11.4.14-winx64.zip') =>
    fakeHttp({
      [API]: {
        releases: {
          '11.4.14': {
            files: [
              {
                file_name: fileName,
                os: 'Windows',
                cpu: 'x86_64',
                checksum: { sha256sum: 'abc' },
                file_download_url: url
              }
            ]
          }
        }
      }
    })

  it('accepts mariadb.org and mariadb.com hosts after upgrading http', async () => {
    const r = await resolveRelease(
      withUrl('http://downloads.mariadb.com/x/mariadb-11.4.14-winx64.zip')
    )
    expect(r.url).toBe('https://downloads.mariadb.com/x/mariadb-11.4.14-winx64.zip')
    expect(r.sha256).toBe('abc')
  })

  it.each([
    'https://evil.example.com/mariadb-11.4.14-winx64.zip',
    'https://mariadb.org.evil.com/mariadb-11.4.14-winx64.zip',
    'https://evilmariadb.org/mariadb-11.4.14-winx64.zip',
    'not a url'
  ])('falls back to pinned for %s', async (url) => {
    expect(await resolveRelease(withUrl(url))).toEqual(PINNED_RELEASE)
  })

  it('uses only the base name of the file name', async () => {
    const r = await resolveRelease(
      withUrl('https://downloads.mariadb.org/a.zip', '../../x/mariadb-11.4.14-winx64.zip')
    )
    expect(r.fileName).toBe('mariadb-11.4.14-winx64.zip')
  })
})

describe('MariaDbBinary', () => {
  it('ignores stray files when finding the top folder', async () => {
    const root = await tempDir()
    const dl = fakeDownload()
    const extractZip = async (_zip: string, dest: string) => {
      await mkdir(join(dest, 'mariadb-11.4.14-winx64', 'bin'), { recursive: true })
      await writeFile(join(dest, 'mariadb-11.4.14-winx64', 'bin', 'mariadbd.exe'), '')
      await writeFile(join(dest, '0-readme.txt'), '')
    }
    const binary = new MariaDbBinary({
      root,
      http: fakeHttp({ [API]: fixture }),
      download: dl.fn,
      extractZip
    })
    await binary.ensure()
    expect(await binary.isInstalled()).toBe(true)
  })

  it('gives progress to every caller of an in-flight install', async () => {
    const { root, extractZip } = await setup()
    const download: DownloadFn = async (o) => {
      await new Promise((r) => setTimeout(r, 10))
      o.onProgress?.(50, 100)
      await mkdir(join(root, 'mariadb'), { recursive: true })
      await writeFile(o.dest, 'x')
    }
    const binary = new MariaDbBinary({
      root,
      http: fakeHttp({ [API]: fixture }),
      download,
      extractZip
    })
    const a: number[] = []
    const b: number[] = []
    await Promise.all([binary.ensure((p) => a.push(p)), binary.ensure((p) => b.push(p))])
    expect(a).toEqual([50])
    expect(b).toEqual([50])
  })

  it('is not installed at first and throws for exe()', async () => {
    const { binary } = await setup()
    expect(await binary.isInstalled()).toBe(false)
    expect(binary.dir()).toBeNull()
    expect(() => binary.exe('mariadbd')).toThrow(
      expect.objectContaining({ code: 'DB_NOT_INSTALLED' })
    )
  })

  it('installs, strips the top folder and verifies the download hash', async () => {
    const { root, binary, dl } = await setup()
    const progress: number[] = []
    await binary.ensure((p) => progress.push(p))
    expect(dl.calls[0]?.hash).toEqual({
      algo: 'sha256',
      value: '9d9b410eb7b65f6616f29d933d76ee90cf7af4ba179a2d437e0f09f5bf6650df'
    })
    expect(await binary.isInstalled()).toBe(true)
    expect(binary.dir()).toBe(join(root, 'mariadb', '11.4.14'))
    expect(binary.exe('mariadbd')).toBe(join(root, 'mariadb', '11.4.14', 'bin', 'mariadbd.exe'))
    expect(binary.exe('mariadb-dump')).toBe(
      join(root, 'mariadb', '11.4.14', 'bin', 'mariadb-dump.exe')
    )
    expect(await pathExists(join(root, 'mariadb', '11.4.14', 'bin', 'mariadbd.exe'))).toBe(true)
    expect(JSON.parse(await readFile(join(root, 'mariadb', 'current.json'), 'utf8'))).toEqual({
      version: '11.4.14'
    })
    expect(await pathExists(join(root, 'mariadb', 'mariadb-11.4.14-winx64.zip'))).toBe(false)
    expect(await pathExists(join(root, 'mariadb', '11.4.14.staging'))).toBe(false)
  })

  it('installs once for concurrent calls and skips when already installed', async () => {
    const { binary, dl, extractZip } = await setup()
    await Promise.all([binary.ensure(), binary.ensure()])
    expect(dl.calls).toHaveLength(1)
    expect(extractZip).toHaveBeenCalledTimes(1)
    await binary.ensure()
    expect(dl.calls).toHaveLength(1)
  })
})

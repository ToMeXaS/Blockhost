import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { AppError } from '../errors'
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

describe('MariaDbBinary', () => {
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

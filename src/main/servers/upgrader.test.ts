import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { ServerRecord, ServerType, VersionInfo } from '../../shared/types'
import { AppError } from '../errors'
import type { ProviderInstallOptions, ServerProvider } from '../providers/types'
import { tempDir } from '../test-utils'
import { pathExists } from '../util/fs'
import { ServerStore } from './store'
import { newerVersions, ServerUpgrader } from './upgrader'

const ID = '11111111-1111-4111-8111-111111111111'
const v = (id: string, stable = true): VersionInfo => ({ id, stable })

describe('newerVersions', () => {
  it('returns what the source lists above the current version', () => {
    expect(newerVersions([v('26.4'), v('26.3'), v('26.2')], '26.3').map((x) => x.id)).toEqual([
      '26.4'
    ])
  })

  it('offers a release to a server on its pre-release', () => {
    const list = [v('26.4'), v('26.4-rc-2', false), v('26.4-rc-1', false), v('26.3')]
    expect(newerVersions(list, '26.4-rc-2').map((x) => x.id)).toEqual(['26.4'])
  })

  it('leaves out an older version that was merely published later', () => {
    const list = [v('1.21.11'), v('26.1-snapshot-1', false), v('1.21.10')]
    expect(newerVersions(list, '26.1-snapshot-1')).toEqual([])
  })

  it('compares numbers when the source no longer lists the current version', () => {
    expect(newerVersions([v('26.4'), v('26.2')], '26.3').map((x) => x.id)).toEqual(['26.4'])
    expect(newerVersions([v('26.4')], 'craftmine')).toEqual([])
  })

  it('knows week-named snapshots only by their place in the list', () => {
    const list = [v('1.21.5'), v('25w14a', false), v('1.21.4')]
    expect(newerVersions(list, '25w14a').map((x) => x.id)).toEqual(['1.21.5'])
    expect(newerVersions(list, '1.21.4').map((x) => x.id)).toEqual(['1.21.5', '25w14a'])
  })
})

async function setup(opts: { rec?: Partial<ServerRecord>; builds?: VersionInfo[] } = {}) {
  const root = await tempDir()
  const store = new ServerStore(join(root, 'servers.json'))
  await store.load()
  const dir = join(root, 'srv')
  await mkdir(join(dir, 'world'), { recursive: true })
  await mkdir(join(dir, 'libraries', 'old'), { recursive: true })
  await writeFile(join(dir, 'server.jar'), 'old jar')
  await writeFile(join(dir, 'world', 'level.dat'), 'world')
  await writeFile(join(dir, 'user_jvm_args.txt'), 'mine')
  await store.add({
    id: ID,
    name: 'Survival',
    type: 'paper',
    mcVersion: '26.3',
    build: '10',
    dir,
    ramMb: 2048,
    port: 25565,
    jvmArgs: [],
    launch: { args: ['-jar', 'server.jar'] },
    installState: 'ready',
    createdAt: '2026-10-18T12:00:00.000Z',
    ...opts.rec
  })
  const calls: string[] = []
  const install = vi.fn(async (o: ProviderInstallOptions) => {
    calls.push('install')
    await writeFile(join(o.dir, 'server.jar'), 'new jar')
    await mkdir(join(o.dir, 'libraries', 'new'), { recursive: true })
    await writeFile(join(o.dir, 'user_jvm_args.txt'), 'default')
    await writeFile(join(o.dir, 'extra.txt'), 'x')
    return { args: ['-jar', 'server.jar'] }
  })
  const provider: ServerProvider = {
    type: 'paper',
    label: 'Paper',
    listVersions: async () => [v('26.4'), v('26.3'), v('26.2')],
    listBuilds: async () => opts.builds ?? [v('12', false), v('11'), v('10')],
    install
  }
  let active = false
  const content = {
    updateAll: vi.fn(async () => {
      calls.push(`plugins for ${store.get(ID).mcVersion}`)
      return { updated: [{ title: 'A', from: '1', to: '2' }], failed: [] }
    }),
    setEnabled: vi.fn(async () => {})
  }
  const backup = vi.fn(async () => {
    calls.push('backup')
    expect(await readFile(join(dir, 'server.jar'), 'utf8')).toBe('old jar')
    return { file: 'b.zip' }
  })
  const requiredMajor = vi.fn(async () => 25)
  const probeJava = vi.fn(async (): Promise<number | null> => 21)
  const upgrader = new ServerUpgrader({
    store,
    providers: { paper: provider } as unknown as Record<ServerType, ServerProvider>,
    java: { forInstall: vi.fn(async () => 'java.exe'), requiredMajor },
    probeJava,
    isActive: () => active,
    exclusive: (_id, fn) => fn(backup),
    content,
    emit: vi.fn()
  })
  const run = (over = {}) =>
    upgrader.upgrade(ID, { mcVersion: '26.4', updatePlugins: true, disable: [], ...over })
  const jar = () => readFile(join(dir, 'server.jar'), 'utf8')
  const siblings = async () => (await readdir(root)).filter((n) => n.startsWith('srv')).sort()
  return {
    dir,
    store,
    provider,
    install,
    content,
    backup,
    calls,
    upgrader,
    run,
    jar,
    siblings,
    probeJava,
    setActive: (on: boolean) => {
      active = on
    }
  }
}

describe('ServerUpgrader.options', () => {
  it('lists newer versions and a newer stable build', async () => {
    const { upgrader } = await setup()
    expect(await upgrader.options(ID)).toEqual({ versions: [v('26.4')], refresh: { build: '11' } })
  })

  it('offers no rebuild when the server already has the newest stable build, or a later one', async () => {
    for (const build of ['11', '12']) {
      const { upgrader } = await setup({ rec: { build } })
      expect((await upgrader.options(ID)).refresh).toBeNull()
    }
  })

  it('still offers versions when builds cannot be looked up', async () => {
    const { upgrader, provider } = await setup()
    provider.listBuilds = async () => {
      throw new AppError('HTTP', 'down')
    }
    expect(await upgrader.options(ID)).toEqual({ versions: [v('26.4')], refresh: null })
  })
})

describe('ServerUpgrader.upgrade', () => {
  it('prepares, backs up, swaps the files in, then updates plugins for the new version', async () => {
    const { run, calls, dir, store, jar, siblings } = await setup()
    const result = await run()
    expect(calls).toEqual(['install', 'backup', 'plugins for 26.4'])
    expect(await jar()).toBe('new jar')
    expect(await readdir(join(dir, 'libraries'))).toEqual(['new'])
    expect(await readFile(join(dir, 'world', 'level.dat'), 'utf8')).toBe('world')
    expect(await readFile(join(dir, 'user_jvm_args.txt'), 'utf8')).toBe('mine')
    expect(store.get(ID)).toMatchObject({ mcVersion: '26.4', build: '11' })
    expect(await siblings()).toEqual(['srv'])
    expect(result).toEqual({
      backupFile: 'b.zip',
      plugins: { updated: [{ title: 'A', from: '1', to: '2' }], failed: [] }
    })
  })

  it('leaves the server alone when the download fails, without making a backup', async () => {
    const { run, install, backup, jar, siblings, store } = await setup()
    install.mockRejectedValueOnce(new AppError('HTTP', 'offline'))
    await expect(run()).rejects.toThrow('offline')
    expect(backup).not.toHaveBeenCalled()
    expect(await jar()).toBe('old jar')
    expect(store.get(ID).mcVersion).toBe('26.3')
    expect(await siblings()).toEqual(['srv'])
  })

  it('leaves the server alone when the backup fails', async () => {
    const { run, backup, jar, siblings, store } = await setup()
    backup.mockRejectedValueOnce(new Error('disk full'))
    await expect(run()).rejects.toThrow('disk full')
    expect(await jar()).toBe('old jar')
    expect(store.get(ID).mcVersion).toBe('26.3')
    expect(await siblings()).toEqual(['srv'])
  })

  it('puts the old files back when saving the new version fails', async () => {
    const { run, dir, store, jar, siblings } = await setup()
    vi.spyOn(store, 'update').mockRejectedValueOnce(new Error('locked'))
    await expect(run()).rejects.toThrow('locked')
    expect(await jar()).toBe('old jar')
    expect(await readdir(join(dir, 'libraries'))).toEqual(['old'])
    expect(await pathExists(join(dir, 'extra.txt'))).toBe(false)
    expect(await siblings()).toEqual(['srv'])
  })

  it('explains files held by another program', async () => {
    const { run, store } = await setup()
    vi.spyOn(store, 'update').mockRejectedValueOnce(
      Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' })
    )
    await expect(run()).rejects.toMatchObject({ code: 'FILES_LOCKED' })
  })

  it('moves away a launch jar the new version no longer uses', async () => {
    const { run, dir } = await setup({ rec: { launch: { args: ['-jar', 'paper-26.3.jar'] } } })
    await writeFile(join(dir, 'paper-26.3.jar'), 'old')
    await run()
    expect(await pathExists(join(dir, 'paper-26.3.jar'))).toBe(false)
  })

  it('never touches a launch path outside the server folder', async () => {
    const { run, dir } = await setup({ rec: { launch: { args: ['-jar', '..\\other.jar'] } } })
    await writeFile(join(dir, '..', 'other.jar'), 'keep')
    await run()
    expect(await pathExists(join(dir, '..', 'other.jar'))).toBe(true)
  })

  it('refuses a running server, an older version and an unknown one', async () => {
    const { run, install, setActive } = await setup()
    await expect(run({ mcVersion: '26.2' })).rejects.toMatchObject({ code: 'VERSION_NOT_NEWER' })
    await expect(run({ mcVersion: '99.9' })).rejects.toMatchObject({ code: 'VERSION_NOT_NEWER' })
    setActive(true)
    await expect(run()).rejects.toMatchObject({ code: 'SERVER_RUNNING' })
    expect(install).not.toHaveBeenCalled()
  })

  it('allows the same version when there is a newer build', async () => {
    const { run, store } = await setup()
    await run({ mcVersion: '26.3' })
    expect(store.get(ID)).toMatchObject({ mcVersion: '26.3', build: '11' })
  })

  it('refuses when the custom Java is too old for the new version', async () => {
    const { run, install } = await setup({ rec: { javaPath: 'C:/java21/java.exe' } })
    await expect(run()).rejects.toMatchObject({ code: 'JAVA_TOO_OLD' })
    expect(install).not.toHaveBeenCalled()
  })

  it('turns off the plugins it was told to, and reports a plugin failure without failing', async () => {
    const { run, content, store } = await setup()
    content.updateAll.mockRejectedValueOnce(new Error('Modrinth is down'))
    const result = await run({ disable: ['old.jar'] })
    expect(content.setEnabled).toHaveBeenCalledWith(ID, 'old.jar', false)
    expect(result.plugins).toEqual({
      updated: [],
      failed: [{ title: 'Plugin updates', message: 'Modrinth is down' }]
    })
    expect(store.get(ID).mcVersion).toBe('26.4')
  })

  it('skips plugin updates when not asked for', async () => {
    const { run, content } = await setup()
    await run({ updatePlugins: false })
    expect(content.updateAll).not.toHaveBeenCalled()
  })
})

describe('ServerUpgrader.recover', () => {
  /** Leaves the folders as a crash straight after the swap would. */
  async function crashed(saved: boolean) {
    const s = await setup()
    const update = s.store.update.bind(s.store)
    vi.spyOn(s.store, 'update').mockImplementation(async (id, patch) => {
      if (saved) await update(id, patch)
      throw new Error('power cut')
    })
    vi.spyOn(
      s.upgrader as unknown as { rollBack: () => Promise<void> },
      'rollBack'
    ).mockResolvedValueOnce(undefined)
    await expect(s.run()).rejects.toThrow('power cut')
    expect(await s.jar()).toBe('new jar')
    return s
  }

  it('undoes a swap the server record never learned about', async () => {
    const { upgrader, jar, dir, siblings } = await crashed(false)
    await upgrader.recover()
    expect(await jar()).toBe('old jar')
    expect(await readdir(join(dir, 'libraries'))).toEqual(['old'])
    expect(await pathExists(join(dir, 'extra.txt'))).toBe(false)
    expect(await siblings()).toEqual(['srv'])
  })

  it('finishes an undo that was itself cut off', async () => {
    const { upgrader, jar, dir, siblings } = await crashed(false)
    // The first undo got as far as putting the jar back.
    await rm(join(dir, 'server.jar'))
    await rename(join(`${dir}.blockhost-previous`, 'files', 'server.jar'), join(dir, 'server.jar'))
    await upgrader.recover()
    expect(await jar()).toBe('old jar')
    expect(await readdir(join(dir, 'libraries'))).toEqual(['old'])
    expect(await siblings()).toEqual(['srv'])
  })

  it('keeps a swap that was already recorded', async () => {
    const { upgrader, jar, siblings } = await crashed(true)
    await upgrader.recover()
    expect(await jar()).toBe('new jar')
    expect(await siblings()).toEqual(['srv'])
  })
})

import { createWriteStream } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import yazl from 'yazl'
import { describe, expect, it } from 'vitest'
import type { ImportServerInput, ServerRecord } from '../../shared/types'
import { tempDir } from '../test-utils'
import { ServerImporter } from './importer'
import { ServerStore } from './store'

const ID = '22222222-2222-4222-8222-222222222222'

async function writeVanillaJar(path: string): Promise<void> {
  const zip = new yazl.ZipFile()
  zip.addBuffer(Buffer.from(JSON.stringify({ id: '1.21.4' })), 'version.json')
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(path))
}

async function setup(opts: { jar?: boolean; eula?: boolean } = {}) {
  const root = await tempDir()
  const store = new ServerStore(join(root, 'servers.json'))
  await store.load()
  const dir = join(root, 'existing')
  await mkdir(dir, { recursive: true })
  if (opts.jar !== false) await writeVanillaJar(join(dir, 'server.jar'))
  await writeFile(join(dir, 'server.properties'), 'server-port=25570\n')
  if (opts.eula) await writeFile(join(dir, 'eula.txt'), 'eula=true\n')
  const importer = new ServerImporter({
    store,
    reservedDirs: { serversDir: join(root, 'MinecraftServers'), dataDir: join(root, 'Blockhost') },
    newId: () => ID,
    now: () => new Date('2026-12-15T12:00:00Z')
  })
  const input: ImportServerInput = {
    dir,
    name: 'Old World',
    type: 'vanilla',
    mcVersion: '1.21.4',
    ramMb: 2048,
    eulaAccepted: true
  }
  return { root, store, dir, importer, input }
}

const existing = (dir: string): ServerRecord => ({
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Other',
  type: 'vanilla',
  mcVersion: '1.21.4',
  dir,
  ramMb: 2048,
  port: 25565,
  jvmArgs: [],
  installState: 'ready',
  createdAt: '2026-01-01T00:00:00.000Z'
})

describe('ServerImporter', () => {
  it('rejects a folder that was not approved', async () => {
    const { importer, dir, input } = await setup()
    await expect(importer.inspect(dir)).rejects.toMatchObject({ code: 'DIR_NOT_APPROVED' })
    await expect(importer.import(input)).rejects.toMatchObject({ code: 'DIR_NOT_APPROVED' })
  })

  it('rejects a missing folder', async () => {
    const { importer, root } = await setup()
    const gone = join(root, 'nope')
    importer.approve(gone)
    await expect(importer.inspect(gone)).rejects.toMatchObject({ code: 'DIR_MISSING' })
  })

  it('rejects a folder overlapping an existing server', async () => {
    const { importer, store, dir } = await setup()
    await store.add(existing(join(dir, 'sub')))
    importer.approve(dir)
    await expect(importer.inspect(dir)).rejects.toMatchObject({ code: 'DIR_IN_USE' })
  })

  it("rejects Blockhost's own folders but allows a server folder inside the servers folder", async () => {
    const { importer, root, input } = await setup()
    const serversDir = join(root, 'MinecraftServers')
    const dataDir = join(root, 'Blockhost')
    const inside = join(serversDir, 'mine')
    const dataInside = join(dataDir, 'cache')
    for (const d of [inside, dataInside]) await mkdir(d, { recursive: true })
    for (const d of [serversDir, dataDir, dataInside, root, inside]) importer.approve(d)
    for (const d of [serversDir, dataDir, dataInside, root]) {
      await expect(importer.inspect(d)).rejects.toMatchObject({ code: 'DIR_RESERVED' })
    }
    await expect(importer.inspect(inside)).resolves.toMatchObject({ dir: inside })
    expect(input.dir).not.toBe(inside)
  })

  it('rejects a typed version that is not a Minecraft version', async () => {
    const { importer, dir, input } = await setup()
    importer.approve(dir)
    await expect(importer.import({ ...input, mcVersion: 'latest' })).rejects.toMatchObject({
      code: 'VERSION_INVALID',
      message: 'Enter a Minecraft version like 1.21.4.'
    })
  })

  it('rejects a folder with no jar', async () => {
    const { importer, dir, input } = await setup({ jar: false })
    importer.approve(dir)
    await expect(importer.import(input)).rejects.toMatchObject({ code: 'NOT_A_SERVER' })
  })

  it('requires the EULA when eula.txt is missing, and writes it when accepted', async () => {
    const { importer, dir, input } = await setup()
    importer.approve(dir)
    await expect(importer.import({ ...input, eulaAccepted: false })).rejects.toMatchObject({
      code: 'EULA_REQUIRED'
    })
    await expect(stat(join(dir, 'eula.txt'))).rejects.toThrow()
    await importer.import(input)
    expect(await readFile(join(dir, 'eula.txt'), 'utf8')).toContain('eula=true')
  })

  it('does not require the EULA when already accepted', async () => {
    const { importer, dir, input } = await setup({ eula: true })
    importer.approve(dir)
    await importer.import({ ...input, eulaAccepted: false })
    expect(await readFile(join(dir, 'eula.txt'), 'utf8')).toBe('eula=true\n')
  })

  it('imports a vanilla folder in place as ready', async () => {
    const { importer, store, dir, input } = await setup()
    importer.approve(dir)
    const rec = await importer.import(input)
    expect(rec).toMatchObject({
      id: ID,
      name: 'Old World',
      type: 'vanilla',
      mcVersion: '1.21.4',
      dir,
      ramMb: 2048,
      port: 25570,
      jvmArgs: [],
      launch: { args: ['-jar', 'server.jar'] },
      installState: 'ready',
      imported: true,
      createdAt: '2026-12-15T12:00:00.000Z'
    })
    expect(store.get(ID)).toEqual(rec)
    expect(await readFile(join(dir, 'server.properties'), 'utf8')).toBe('server-port=25570\n')
  })

  it('rejects a name that is already taken', async () => {
    const { importer, store, dir, input } = await setup()
    await store.add({ ...existing(join(dir, '..', 'elsewhere')), name: 'old world' })
    importer.approve(dir)
    await expect(importer.import(input)).rejects.toMatchObject({ code: 'NAME_TAKEN' })
  })
})

import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import yazl from 'yazl'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { inspectServerDir } from './importDetect'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'bh-import-'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

async function mk(files: Record<string, string | Buffer>, name = 'srv'): Promise<string> {
  const dir = join(root, name)
  await mkdir(dir, { recursive: true })
  for (const [rel, data] of Object.entries(files)) {
    const path = join(dir, rel)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }
  return dir
}

async function jar(id: string): Promise<Buffer> {
  const path = join(root, `tmp-${Math.random()}.zip`)
  const zip = new yazl.ZipFile()
  zip.addBuffer(Buffer.from(JSON.stringify({ id })), 'version.json')
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(path))
  return readFile(path)
}

describe('inspectServerDir', () => {
  it('detects vanilla', async () => {
    const dir = await mk({ 'server.jar': await jar('1.21.4') })
    expect(await inspectServerDir(dir)).toMatchObject({
      type: 'vanilla',
      mcVersion: '1.21.4',
      launch: { args: ['-jar', 'server.jar'] },
      warnings: []
    })
  })

  it('detects paper', async () => {
    const dir = await mk({
      'server.jar': 'x',
      'config/paper-global.yml': '',
      'versions/1.21.4/paper-1.21.4.jar': 'x'
    })
    expect(await inspectServerDir(dir)).toMatchObject({ type: 'paper', mcVersion: '1.21.4' })
  })

  it('detects purpur', async () => {
    const dir = await mk({
      'purpur-1.21.jar': 'x',
      'purpur.yml': '',
      'cache/mojang_1.21.jar': 'x'
    })
    expect(await inspectServerDir(dir)).toMatchObject({
      type: 'purpur',
      mcVersion: '1.21',
      launch: { args: ['-jar', 'purpur-1.21.jar'] }
    })
  })

  it('picks the highest versions folder', async () => {
    const dir = await mk({
      'server.jar': 'x',
      'paper.yml': '',
      'versions/1.9.4/a.jar': 'x',
      'versions/1.21.4/a.jar': 'x'
    })
    expect((await inspectServerDir(dir)).mcVersion).toBe('1.21.4')
  })

  it('detects fabric', async () => {
    const dir = await mk({
      'fabric-server-launch.jar': 'x',
      'server.jar': await jar('1.20.1')
    })
    expect(await inspectServerDir(dir)).toMatchObject({
      type: 'fabric',
      mcVersion: '1.20.1',
      launch: { args: ['-jar', 'fabric-server-launch.jar'] }
    })
  })

  it('detects forge', async () => {
    const dir = await mk({
      'run.bat':
        'java @user_jvm_args.txt @libraries/net/minecraftforge/forge/1.20.1-47.3.0/win_args.txt %*',
      'libraries/net/minecraftforge/forge/1.20.1-47.3.0/win_args.txt': ''
    })
    expect(await inspectServerDir(dir)).toMatchObject({
      type: 'forge',
      mcVersion: '1.20.1',
      launch: { args: ['@libraries/net/minecraftforge/forge/1.20.1-47.3.0/win_args.txt'] }
    })
  })

  it('detects neoforge', async () => {
    const dir = await mk({
      'run.bat':
        'java @user_jvm_args.txt @libraries/net/neoforged/neoforge/21.1.77/win_args.txt %*',
      'libraries/net/neoforged/neoforge/21.1.77/win_args.txt': ''
    })
    expect(await inspectServerDir(dir)).toMatchObject({ type: 'neoforge', mcVersion: '1.21.1' })
  })

  it('reads port and eula', async () => {
    const dir = await mk({
      'server.jar': await jar('1.21.4'),
      'server.properties': 'server-port=25570\n',
      'eula.txt': '#x\neula=true\n'
    })
    expect(await inspectServerDir(dir)).toMatchObject({ port: 25570, eulaAccepted: true })
    const bare = await mk({ 'server.jar': await jar('1.21.4') }, 'bare')
    expect(await inspectServerDir(bare)).toMatchObject({ port: 25565, eulaAccepted: false })
  })

  it('warns when the version is unknown', async () => {
    const dir = await mk({ 'server.jar': 'not a zip' })
    const res = await inspectServerDir(dir)
    expect(res.mcVersion).toBeNull()
    expect(res.warnings).toContain("Couldn't tell the Minecraft version. Pick it below.")
  })

  it('handles an empty folder', async () => {
    const res = await inspectServerDir(await mk({}))
    expect(res).toMatchObject({ type: null, launch: null })
    expect(res.warnings).toContain('No server jar was found in this folder.')
  })

  it('sanitizes the name', async () => {
    const dir = await mk({ 'server.jar': 'x' }, 'My Server!')
    expect((await inspectServerDir(dir)).name).toBe('My Server')
  })

  it('does not warn about the type for a vanilla jar with version.json and a versions folder', async () => {
    const dir = await mk({
      'server.jar': await jar('1.21.4'),
      'versions/1.21.4/server-1.21.4.jar': 'x'
    })
    expect((await inspectServerDir(dir)).warnings).toEqual([])
  })

  it('reports an accurate warning for a loader install that cannot be launched', async () => {
    const dir = await mk({ 'libraries/net/minecraftforge/forge/1.20.1-47.3.0/a.txt': '' })
    const res = await inspectServerDir(dir)
    expect(res).toMatchObject({ type: null, launch: null })
    expect(res.warnings).toEqual([
      'Found a Forge install but no run.bat or server jar to start it.'
    ])
  })

  it('rejects versions that are not Minecraft versions', async () => {
    const dir = await mk({ 'server.jar': await jar('..'), 'versions/foo/a.jar': 'x' })
    const res = await inspectServerDir(dir)
    expect(res.mcVersion).toBeNull()
    expect(res.warnings).toContain("Couldn't tell the Minecraft version. Pick it below.")
  })

  it('matches root file names case-insensitively', async () => {
    const dir = await mk({ 'Server.jar': await jar('1.21.4'), 'Other.jar': 'x' })
    expect(await inspectServerDir(dir)).toMatchObject({
      type: 'vanilla',
      mcVersion: '1.21.4',
      launch: { args: ['-jar', 'Server.jar'] }
    })
  })

  it('picks the highest loader version folder', async () => {
    const dir = await mk({
      'run.bat':
        'java @user_jvm_args.txt @libraries/net/minecraftforge/forge/1.20.1-47.3.0/win_args.txt %*',
      'libraries/net/minecraftforge/forge/1.12.2-14.23.5/a.txt': '',
      'libraries/net/minecraftforge/forge/1.20.1-47.3.0/a.txt': ''
    })
    expect((await inspectServerDir(dir)).mcVersion).toBe('1.20.1')
  })
})

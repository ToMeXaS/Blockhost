import { createWriteStream } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import yazl from 'yazl'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readZipText } from './zip'

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'bh-zip-'))
})
afterEach(() => rm(dir, { recursive: true, force: true }))

async function makeZip(name: string, files: Record<string, string>): Promise<string> {
  const path = join(dir, name)
  const zip = new yazl.ZipFile()
  for (const [n, c] of Object.entries(files)) zip.addBuffer(Buffer.from(c), n)
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(path))
  return path
}

describe('readZipText', () => {
  it('returns the entry text', async () => {
    const z = await makeZip('a.zip', { 'a.txt': 'hello' })
    expect(await readZipText(z, 'a.txt')).toBe('hello')
  })
  it('returns null for a missing entry', async () => {
    const z = await makeZip('a.zip', { 'a.txt': 'hello' })
    expect(await readZipText(z, 'b.txt')).toBeNull()
  })
  it('returns null for a non-zip', async () => {
    const p = join(dir, 'x.zip')
    await writeFile(p, 'not a zip')
    expect(await readZipText(p, 'a.txt')).toBeNull()
  })
  it('returns null when over maxBytes', async () => {
    const z = await makeZip('a.zip', { 'a.txt': 'x'.repeat(100) })
    expect(await readZipText(z, 'a.txt', 10)).toBeNull()
  })
})

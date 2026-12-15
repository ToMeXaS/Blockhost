import { describe, expect, it } from 'vitest'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tempDir } from '../test-utils'
import { ICON_FILE, MAX_ICON_BYTES, readIcon, validateIconPng, writeIcon } from './icon'

function png(w: number, h: number): Buffer {
  const b = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'ascii')
  b.writeUInt32BE(w, 16)
  b.writeUInt32BE(h, 20)
  return b
}

describe('validateIconPng', () => {
  it('accepts a 64x64 png', () => {
    expect(() => validateIconPng(png(64, 64))).not.toThrow()
  })

  it('rejects wrong sizes, other formats, empty and oversized data', () => {
    expect(() => validateIconPng(png(128, 128))).toThrow(/64/)
    expect(() => validateIconPng(Buffer.from('ffd8ffe000104a464946', 'hex'))).toThrow()
    expect(() => validateIconPng(Buffer.alloc(0))).toThrow()
    const big = Buffer.concat([png(64, 64), Buffer.alloc(MAX_ICON_BYTES)])
    expect(() => validateIconPng(big)).toThrow()
  })
})

describe('writeIcon / readIcon', () => {
  it('round-trips and removes', async () => {
    const dir = await tempDir()
    expect(await readIcon(dir)).toBeNull()
    await writeIcon(dir, png(64, 64).toString('base64'))
    expect(await readIcon(dir)).toBe(`data:image/png;base64,${png(64, 64).toString('base64')}`)
    await writeIcon(dir, null)
    expect(await readIcon(dir)).toBeNull()
    await writeIcon(dir, null)
  })

  it('keeps the previous icon when the new one is invalid', async () => {
    const dir = await tempDir()
    const good = png(64, 64).toString('base64')
    await writeIcon(dir, good)
    await expect(writeIcon(dir, png(32, 32).toString('base64'))).rejects.toMatchObject({
      code: 'ICON_INVALID'
    })
    expect(await readIcon(dir)).toBe(`data:image/png;base64,${good}`)
  })

  it('reads an invalid file on disk as null', async () => {
    const dir = await tempDir()
    await writeFile(join(dir, ICON_FILE), png(10, 10))
    expect(await readIcon(dir)).toBeNull()
  })
})

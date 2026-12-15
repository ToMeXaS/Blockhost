import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { AppError } from '../errors'
import { writeFileAtomic } from '../util/fs'

export const ICON_FILE = 'server-icon.png'
export const MAX_ICON_BYTES = 256 * 1024

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function invalid(message: string): AppError {
  return new AppError('ICON_INVALID', message)
}

export function validateIconPng(bytes: Buffer): void {
  if (bytes.length > MAX_ICON_BYTES) throw invalid('The icon is too large.')
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw invalid('The icon must be a PNG image.')
  }
  if (bytes.toString('ascii', 12, 16) !== 'IHDR') throw invalid('The icon is not a valid PNG.')
  if (bytes.readUInt32BE(16) !== 64 || bytes.readUInt32BE(20) !== 64) {
    throw invalid('The icon must be exactly 64x64 pixels.')
  }
}

export async function readIcon(dir: string): Promise<string | null> {
  let bytes: Buffer
  try {
    bytes = await readFile(join(dir, ICON_FILE))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
  try {
    validateIconPng(bytes)
  } catch {
    return null
  }
  return `data:image/png;base64,${bytes.toString('base64')}`
}

export async function writeIcon(dir: string, base64: string | null): Promise<void> {
  const file = join(dir, ICON_FILE)
  if (base64 === null) {
    await rm(file, { force: true })
    return
  }
  const bytes = Buffer.from(base64, 'base64')
  validateIconPng(bytes)
  await writeFileAtomic(file, bytes)
}

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Names in a server's ops.json. The server owns this file; a missing, locked or malformed one just
 * means no one is marked as an operator.
 */
export async function readOpNames(dir: string): Promise<string[]> {
  let parsed: unknown
  try {
    const text = await readFile(join(dir, 'ops.json'), 'utf8')
    parsed = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.flatMap((entry) =>
    isRecord(entry) && typeof entry.name === 'string' ? [entry.name] : []
  )
}

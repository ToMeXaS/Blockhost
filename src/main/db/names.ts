import { createHash, randomInt } from 'node:crypto'
import { AppError } from '../errors'

export const IDENT_RE = /^[a-z0-9_]{1,64}$/

function slug(text: string, max: number): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max)
    .replace(/_+$/g, '')
}

export function serverSlug(serverName: string): string {
  return slug(serverName, 20) || 'server'
}

export function databaseName(serverName: string, suffix: string): string {
  const suffixSlug = slug(suffix, 64) || 'db'
  return `${serverSlug(serverName)}_${suffixSlug}`.slice(0, 64)
}

export function userName(dbName: string): string {
  if (dbName.length <= 32) return dbName
  const hash = createHash('sha1').update(dbName).digest('hex').slice(0, 6)
  return `${dbName.slice(0, 25)}_${hash}`
}

export function quoteIdent(name: string): string {
  if (!IDENT_RE.test(name)) {
    throw new AppError('DB_BAD_NAME', `Invalid database identifier: ${name}`)
  }
  return `\`${name}\``
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

export function newPassword(): string {
  let out = ''
  for (let i = 0; i < 32; i++) out += ALPHABET[randomInt(ALPHABET.length)]
  return out
}

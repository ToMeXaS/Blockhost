import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { DatabaseInfo } from '../../shared/types'
import { AppError } from '../errors'
import { writeFileAtomic } from '../util/fs'

export interface Crypto {
  available(): boolean
  encrypt(s: string): Buffer
  decrypt(b: Buffer): string
}

interface StoredDatabase extends DatabaseInfo {
  password: string
}

interface RegistryFile {
  version: 1
  port?: number
  root?: string
  databases: StoredDatabase[]
}

function publicInfo({ password: _password, ...info }: StoredDatabase): DatabaseInfo {
  return info
}

/** Database metadata plus DPAPI-encrypted passwords, stored in one JSON file. */
export class DatabaseRegistry {
  private data: RegistryFile = { version: 1, databases: [] }

  constructor(
    private readonly file: string,
    private readonly crypto: Crypto
  ) {}

  async load(): Promise<void> {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8')) as Partial<RegistryFile>
      this.data = {
        version: 1,
        port: parsed.port,
        root: parsed.root,
        databases: Array.isArray(parsed.databases) ? parsed.databases : []
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT' && !(err instanceof SyntaxError)) {
        throw err
      }
      this.data = { version: 1, databases: [] }
    }
  }

  list(serverId?: string): DatabaseInfo[] {
    return this.data.databases
      .filter((d) => serverId === undefined || d.serverId === serverId)
      .map(publicInfo)
  }

  get(id: string): DatabaseInfo {
    return publicInfo(this.find(id))
  }

  async add(info: Omit<DatabaseInfo, 'id' | 'createdAt'>, password: string): Promise<DatabaseInfo> {
    const stored: StoredDatabase = {
      ...info,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      password: this.seal(password)
    }
    this.data.databases.push(stored)
    await this.save()
    return publicInfo(stored)
  }

  password(id: string): string {
    return this.open(this.find(id).password)
  }

  async setPassword(id: string, password: string): Promise<void> {
    const entry = this.find(id)
    entry.password = this.seal(password)
    await this.save()
  }

  async remove(id: string): Promise<void> {
    this.find(id)
    this.data.databases = this.data.databases.filter((d) => d.id !== id)
    await this.save()
  }

  rootPassword(): string | null {
    return this.data.root ? this.open(this.data.root) : null
  }

  async setRootPassword(p: string): Promise<void> {
    this.data.root = this.seal(p)
    await this.save()
  }

  port(): number | null {
    return this.data.port ?? null
  }

  async setPort(p: number): Promise<void> {
    this.data.port = p
    await this.save()
  }

  private find(id: string): StoredDatabase {
    const found = this.data.databases.find((d) => d.id === id)
    if (!found) throw new AppError('DB_NOT_FOUND', 'That database no longer exists')
    return found
  }

  private seal(plain: string): string {
    this.requireEncryption()
    return this.crypto.encrypt(plain).toString('base64')
  }

  private open(b64: string): string {
    this.requireEncryption()
    return this.crypto.decrypt(Buffer.from(b64, 'base64'))
  }

  private requireEncryption(): void {
    if (!this.crypto.available()) {
      throw new AppError('DB_NO_ENCRYPTION', 'Secure storage is not available on this system')
    }
  }

  private save(): Promise<void> {
    return writeFileAtomic(this.file, JSON.stringify(this.data, null, 2))
  }
}

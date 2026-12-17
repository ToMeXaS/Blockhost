import { randomUUID } from 'node:crypto'
import { readFile, rename } from 'node:fs/promises'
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
  private queue: Promise<void> = Promise.resolve()

  constructor(
    private readonly file: string,
    private readonly crypto: Crypto
  ) {}

  async load(): Promise<void> {
    let text: string
    try {
      text = await readFile(this.file, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        this.data = { version: 1, databases: [] }
        return
      }
      throw err
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = undefined
    }
    const valid = parseFile(parsed)
    if (valid) {
      this.data = valid
      return
    }
    const backup = `${this.file}.corrupt-${Date.now()}`
    await rename(this.file, backup)
    console.warn(`Database registry was unreadable; moved it to ${backup} and started empty`)
    this.data = { version: 1, databases: [] }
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
    return this.mutate((draft) => {
      const stored: StoredDatabase = {
        ...info,
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        password: this.seal(password)
      }
      draft.databases.push(stored)
      return publicInfo(stored)
    })
  }

  password(id: string): string {
    return this.open(this.find(id).password)
  }

  async setPassword(id: string, password: string): Promise<void> {
    await this.mutate((draft) => {
      this.find(id, draft).password = this.seal(password)
    })
  }

  async remove(id: string): Promise<void> {
    await this.mutate((draft) => {
      this.find(id, draft)
      draft.databases = draft.databases.filter((d) => d.id !== id)
    })
  }

  /** Puts one server's databases in the given order; other servers' entries keep their slots. */
  async reorder(serverId: string, ids: string[]): Promise<void> {
    await this.mutate((draft) => {
      const slots = draft.databases.flatMap((d, i) => (d.serverId === serverId ? [i] : []))
      const byId = new Map(slots.map((i) => [draft.databases[i].id, draft.databases[i]]))
      if (
        ids.length !== slots.length ||
        new Set(ids).size !== ids.length ||
        !ids.every((id) => byId.has(id))
      ) {
        throw new AppError('DB_BAD_NAME', "That order does not match this server's databases.")
      }
      slots.forEach((slot, n) => {
        draft.databases[slot] = byId.get(ids[n])!
      })
    })
  }

  rootPassword(): string | null {
    return this.data.root ? this.open(this.data.root) : null
  }

  async setRootPassword(p: string): Promise<void> {
    await this.mutate((draft) => {
      draft.root = this.seal(p)
    })
  }

  port(): number | null {
    return this.data.port ?? null
  }

  async setPort(p: number): Promise<void> {
    await this.mutate((draft) => {
      draft.port = p
    })
  }

  private find(id: string, from: RegistryFile = this.data): StoredDatabase {
    const found = from.databases.find((d) => d.id === id)
    if (!found) throw new AppError('DB_NOT_FOUND', 'That database no longer exists')
    return found
  }

  private seal(plain: string): string {
    if (!this.crypto.available()) {
      throw new AppError(
        'DB_NO_ENCRYPTION',
        "Windows couldn't protect the database passwords, so databases can't be created on this PC."
      )
    }
    return this.crypto.encrypt(plain).toString('base64')
  }

  private open(b64: string): string {
    try {
      if (!this.crypto.available()) throw new Error('unavailable')
      return this.crypto.decrypt(Buffer.from(b64, 'base64'))
    } catch {
      throw new AppError('DB_LOCKED', "Windows couldn't unlock the database passwords.")
    }
  }

  /** Applies `fn` to a copy of the state, saves it, and only then adopts it; saves run one at a time. */
  private mutate<T>(fn: (draft: RegistryFile) => T): Promise<T> {
    const run = this.queue.then(async () => {
      const draft = structuredClone(this.data)
      const result = fn(draft)
      await writeFileAtomic(this.file, JSON.stringify(draft, null, 2))
      this.data = draft
      return result
    })
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }
}

function parseFile(raw: unknown): RegistryFile | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.databases)) return null
  if (o.port !== undefined && typeof o.port !== 'number') return null
  if (o.root !== undefined && typeof o.root !== 'string') return null
  for (const d of o.databases) {
    if (typeof d !== 'object' || d === null) return null
    const e = d as Record<string, unknown>
    for (const k of ['id', 'serverId', 'name', 'user', 'createdAt', 'password']) {
      if (typeof e[k] !== 'string') return null
    }
  }
  return {
    version: 1,
    port: o.port as number | undefined,
    root: o.root as string | undefined,
    databases: o.databases as StoredDatabase[]
  }
}

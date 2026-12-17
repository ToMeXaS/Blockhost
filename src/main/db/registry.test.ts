import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { tempDir } from '../test-utils'
import { type Crypto, DatabaseRegistry } from './registry'

const fakeCrypto = (available = true): Crypto => ({
  available: () => available,
  encrypt: (s) => Buffer.from([...s].reverse().join('')),
  decrypt: (b) => [...b.toString()].reverse().join('')
})

async function setup(available = true) {
  const file = join(await tempDir(), 'databases.json')
  const reg = new DatabaseRegistry(file, fakeCrypto(available))
  await reg.load()
  return { file, reg }
}

const NO_ENC_MSG =
  "Windows couldn't protect the database passwords, so databases can't be created on this PC."
const LOCKED_MSG = "Windows couldn't unlock the database passwords."

describe('DatabaseRegistry', () => {
  it('round-trips add, list, password and remove', async () => {
    const { reg } = await setup()
    const a = await reg.add({ serverId: 's1', name: 'a_db', user: 'a_db' }, 'secret-one')
    await reg.add({ serverId: 's2', name: 'b_db', user: 'b_db' }, 'secret-two')
    expect(reg.list()).toHaveLength(2)
    expect(reg.list('s1').map((d) => d.name)).toEqual(['a_db'])
    expect(reg.get(a.id).createdAt).toBeTruthy()
    expect(reg.password(a.id)).toBe('secret-one')
    await reg.setPassword(a.id, 'new')
    expect(reg.password(a.id)).toBe('new')
    await reg.remove(a.id)
    expect(reg.list()).toHaveLength(1)
    expect(() => reg.get(a.id)).toThrow(/no longer exists/)
  })

  it('persists across reloads without plaintext passwords', async () => {
    const { file, reg } = await setup()
    const a = await reg.add({ serverId: 's1', name: 'a_db', user: 'a_db' }, 'plainsecret')
    await reg.setRootPassword('rootsecret')
    await reg.setPort(3310)
    const raw = await readFile(file, 'utf8')
    expect(raw).not.toContain('plainsecret')
    expect(raw).not.toContain('rootsecret')

    const again = new DatabaseRegistry(file, fakeCrypto())
    await again.load()
    expect(again.list()).toHaveLength(1)
    expect(again.password(a.id)).toBe('plainsecret')
    expect(again.rootPassword()).toBe('rootsecret')
    expect(again.port()).toBe(3310)
  })

  it('has null defaults', async () => {
    const { reg } = await setup()
    expect(reg.rootPassword()).toBeNull()
    expect(reg.port()).toBeNull()
  })

  it('refuses to store secrets without encryption', async () => {
    const { reg } = await setup(false)
    await expect(reg.add({ serverId: 's', name: 'n', user: 'u' }, 'p')).rejects.toMatchObject({
      code: 'DB_NO_ENCRYPTION',
      message: NO_ENC_MSG
    })
    await expect(reg.setRootPassword('p')).rejects.toMatchObject({
      code: 'DB_NO_ENCRYPTION',
      message: NO_ENC_MSG
    })
    expect(reg.list()).toHaveLength(0)
  })

  it('reports DB_LOCKED when passwords cannot be decrypted', async () => {
    const { file, reg } = await setup()
    const a = await reg.add({ serverId: 's', name: 'n', user: 'u' }, 'p')
    await reg.setRootPassword('r')
    const locked = expect.objectContaining({ code: 'DB_LOCKED', message: LOCKED_MSG })
    const off = new DatabaseRegistry(file, fakeCrypto(false))
    await off.load()
    expect(() => off.password(a.id)).toThrow(locked)
    expect(() => off.rootPassword()).toThrow(locked)
    const broken = new DatabaseRegistry(file, {
      ...fakeCrypto(),
      decrypt: () => {
        throw new Error('bad blob')
      }
    })
    await broken.load()
    expect(() => broken.password(a.id)).toThrow(locked)
  })

  async function corruptCase(content: string) {
    const dir = await tempDir()
    const file = join(dir, 'databases.json')
    await writeFile(file, content)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const reg = new DatabaseRegistry(file, fakeCrypto())
    await reg.load()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    expect(reg.list()).toEqual([])
    const files = await readdir(dir)
    const backup = files.find((f) => f.startsWith(basename(file) + '.corrupt-'))
    expect(backup).toBeTruthy()
    expect(await readFile(join(dir, backup as string), 'utf8')).toBe(content)
    expect(files).not.toContain('databases.json')
  }

  it('moves unparseable JSON aside instead of overwriting it', async () => {
    await corruptCase('{ not json')
  })

  it.each(['null', '"text"', '[]', '{"version":1}', '{"databases":[{"id":1}]}'])(
    'moves an invalid shape (%s) aside',
    async (content) => {
      await corruptCase(content)
    }
  )

  it('leaves memory unchanged when a write fails, and keeps working afterwards', async () => {
    const { file, reg } = await setup()
    const a = await reg.add({ serverId: 's', name: 'n', user: 'u' }, 'p')
    await rm(file)
    await mkdir(file) // writes onto a directory fail
    await expect(reg.setPort(1234)).rejects.toThrow()
    await expect(reg.add({ serverId: 's', name: 'm', user: 'm' }, 'p')).rejects.toThrow()
    await expect(reg.remove(a.id)).rejects.toThrow()
    expect(reg.port()).toBeNull()
    expect(reg.list()).toHaveLength(1)
    await rm(file, { recursive: true })
    await reg.setPort(5)
    expect(reg.port()).toBe(5)
  })

  it('serializes concurrent mutations without losing updates', async () => {
    const { file, reg } = await setup()
    await Promise.all([
      reg.add({ serverId: 's', name: 'a', user: 'a' }, 'p'),
      reg.add({ serverId: 's', name: 'b', user: 'b' }, 'p'),
      reg.setPort(9)
    ])
    const again = new DatabaseRegistry(file, fakeCrypto())
    await again.load()
    expect(again.list()).toHaveLength(2)
    expect(again.port()).toBe(9)
  })

  it("reorders one server's databases and persists it, leaving other servers in place", async () => {
    const { file, reg } = await setup()
    const a = await reg.add({ serverId: 's1', name: 'a', user: 'a' }, 'p')
    const x = await reg.add({ serverId: 's2', name: 'x', user: 'x' }, 'p')
    const b = await reg.add({ serverId: 's1', name: 'b', user: 'b' }, 'p')
    const c = await reg.add({ serverId: 's1', name: 'c', user: 'c' }, 'p')
    await reg.reorder('s1', [c.id, a.id, b.id])
    expect(reg.list('s1').map((d) => d.name)).toEqual(['c', 'a', 'b'])
    expect(reg.list().map((d) => d.name)).toEqual(['c', 'x', 'a', 'b'])
    const again = new DatabaseRegistry(file, fakeCrypto())
    await again.load()
    expect(again.list('s1').map((d) => d.id)).toEqual([c.id, a.id, b.id])
    expect(again.password(x.id)).toBe('p')
  })

  it("rejects an order that does not match the server's databases", async () => {
    const { reg } = await setup()
    const a = await reg.add({ serverId: 's1', name: 'a', user: 'a' }, 'p')
    const b = await reg.add({ serverId: 's1', name: 'b', user: 'b' }, 'p')
    const x = await reg.add({ serverId: 's2', name: 'x', user: 'x' }, 'p')
    const bad = expect.objectContaining({
      code: 'DB_BAD_NAME',
      message: "That order does not match this server's databases."
    })
    await expect(reg.reorder('s1', [a.id])).rejects.toEqual(bad)
    await expect(reg.reorder('s1', [a.id, a.id])).rejects.toEqual(bad)
    await expect(reg.reorder('s1', [a.id, x.id])).rejects.toEqual(bad)
    await expect(reg.reorder('s1', [a.id, b.id, 'nope'])).rejects.toEqual(bad)
    expect(reg.list().map((d) => d.name)).toEqual(['a', 'b', 'x'])
  })
})

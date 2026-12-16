import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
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
      code: 'DB_NO_ENCRYPTION'
    })
    await expect(reg.setRootPassword('p')).rejects.toMatchObject({ code: 'DB_NO_ENCRYPTION' })
  })
})

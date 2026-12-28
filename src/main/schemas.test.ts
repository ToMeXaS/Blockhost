import { describe, expect, it } from 'vitest'
import {
  commandSchema,
  configChangeSchema,
  configFileIdSchema,
  contentFileSchema,
  contentRefSchema,
  contentSearchSchema,
  dbChangesSchema,
  dbIdSchema,
  dbRowsQuerySchema,
  dbSqlSchema,
  dbSuffixSchema,
  dbTableSchema,
  versionIdSchema,
  createServerSchema,
  httpsUrlSchema,
  javaMajorSchema,
  nameSchema,
  playerNameSchema,
  propertyEntriesSchema,
  serverPatchSchema
} from './schemas'

const validCreate = {
  name: 'Survival (2026)',
  type: 'paper',
  mcVersion: '26.3',
  dir: 'C:\\Users\\me\\Documents\\MinecraftServers\\Survival',
  ramMb: 4096,
  port: 25565,
  eulaAccepted: true
}

describe('createServerSchema', () => {
  it('accepts a valid request', () => {
    expect(createServerSchema.parse(validCreate)).toMatchObject({ name: 'Survival (2026)' })
  })

  it('requires the EULA to be accepted', () => {
    expect(createServerSchema.safeParse({ ...validCreate, eulaAccepted: false }).success).toBe(
      false
    )
  })

  it('rejects relative folders, bad names, unknown types and bad ports', () => {
    expect(createServerSchema.safeParse({ ...validCreate, dir: 'servers\\x' }).success).toBe(false)
    expect(createServerSchema.safeParse({ ...validCreate, name: 'a/b' }).success).toBe(false)
    expect(createServerSchema.safeParse({ ...validCreate, type: 'bukkit' }).success).toBe(false)
    expect(createServerSchema.safeParse({ ...validCreate, port: 70000 }).success).toBe(false)
  })
})

describe('nameSchema', () => {
  it('accepts normal names', () => {
    expect(nameSchema.safeParse('Survival (2026)').success).toBe(true)
  })

  it('rejects dot/space-only names, trailing dots/spaces and reserved device names', () => {
    expect(nameSchema.safeParse('.').success).toBe(false)
    expect(nameSchema.safeParse('..').success).toBe(false)
    expect(nameSchema.safeParse('name.').success).toBe(false)
    expect(nameSchema.safeParse('CON').success).toBe(false)
    expect(nameSchema.safeParse('con').success).toBe(false)
    expect(nameSchema.safeParse('nul.txt').success).toBe(false)
    expect(nameSchema.safeParse('COM1').success).toBe(false)
  })
})

describe('serverPatchSchema', () => {
  it('accepts the behavior settings', () => {
    expect(
      serverPatchSchema.parse({
        startOnLaunch: true,
        optimizedFlags: false,
        confirmStop: false,
        dailyRestart: { time: '04:00' }
      })
    ).toEqual({
      startOnLaunch: true,
      optimizedFlags: false,
      confirmStop: false,
      dailyRestart: { time: '04:00' }
    })
    expect(serverPatchSchema.parse({ dailyRestart: null })).toEqual({ dailyRestart: null })
    expect(serverPatchSchema.safeParse({ dailyRestart: { time: '23:59' } }).success).toBe(true)
  })

  it('accepts the control toggle', () => {
    expect(serverPatchSchema.parse({ allowControl: true })).toEqual({ allowControl: true })
    expect(serverPatchSchema.safeParse({ allowControl: 'yes' }).success).toBe(false)
  })

  it('accepts the UPnP toggle', () => {
    expect(serverPatchSchema.parse({ upnp: true })).toEqual({ upnp: true })
    expect(serverPatchSchema.safeParse({ upnp: 'yes' }).success).toBe(false)
  })

  it.each(['24:00', '4:00', 'ab:cd', '12:60'])('rejects daily restart time %s', (time) => {
    expect(serverPatchSchema.safeParse({ dailyRestart: { time } }).success).toBe(false)
  })

  it('accepts the auto-restart toggle', () => {
    expect(serverPatchSchema.parse({ autoRestart: false })).toEqual({ autoRestart: false })
    expect(serverPatchSchema.safeParse({ autoRestart: 'yes' }).success).toBe(false)
  })

  it('accepts partial patches and null javaPath', () => {
    expect(serverPatchSchema.parse({ ramMb: 2048, javaPath: null })).toEqual({
      ramMb: 2048,
      javaPath: null
    })
  })

  it('accepts a whole-GB disk limit or null, and rejects anything else', () => {
    expect(serverPatchSchema.parse({ diskLimitMb: 10_240 })).toEqual({ diskLimitMb: 10_240 })
    expect(serverPatchSchema.parse({ diskLimitMb: null })).toEqual({ diskLimitMb: null })
    for (const bad of [0, 512, 1500, -1024, 1024.5]) {
      expect(serverPatchSchema.safeParse({ diskLimitMb: bad }).success).toBe(false)
    }
  })

  it('rejects unknown keys', () => {
    expect(serverPatchSchema.safeParse({ launch: { args: ['-jar', 'evil.jar'] } }).success).toBe(
      false
    )
  })

  it('only allows JVM options and blocks command hooks', () => {
    expect(serverPatchSchema.safeParse({ jvmArgs: ['-XX:+UseG1GC', '-Dfoo=bar'] }).success).toBe(
      true
    )
    expect(serverPatchSchema.safeParse({ jvmArgs: ['nogui'] }).success).toBe(false)
    expect(serverPatchSchema.safeParse({ jvmArgs: ['-XX:OnOutOfMemoryError=calc'] }).success).toBe(
      false
    )
  })

  it('blocks native agent JVM options', () => {
    expect(serverPatchSchema.safeParse({ jvmArgs: ['-agentpath:evil.dll'] }).success).toBe(false)
    expect(serverPatchSchema.safeParse({ jvmArgs: ['-agentlib:evil'] }).success).toBe(false)
    expect(serverPatchSchema.safeParse({ jvmArgs: ['-javaagent:evil.jar'] }).success).toBe(false)
  })
})

describe('other schemas', () => {
  it('rejects multi-line commands', () => {
    expect(commandSchema.safeParse('say hi').success).toBe(true)
    expect(commandSchema.safeParse('stop\nop me').success).toBe(false)
  })

  it('validates property keys', () => {
    expect(propertyEntriesSchema.safeParse([{ key: 'motd', value: 'Hi: there' }]).success).toBe(
      true
    )
    expect(propertyEntriesSchema.safeParse([{ key: 'bad key', value: 'x' }]).success).toBe(false)
  })

  it('only allows https URLs', () => {
    expect(httpsUrlSchema.safeParse('https://aka.ms/MinecraftEULA').success).toBe(true)
    expect(httpsUrlSchema.safeParse('http://example.com').success).toBe(false)
    expect(httpsUrlSchema.safeParse('file:///C:/Windows').success).toBe(false)
  })

  it('only allows managed Java majors', () => {
    expect(javaMajorSchema.safeParse(21).success).toBe(true)
    expect(javaMajorSchema.safeParse(11).success).toBe(false)
  })
})

describe('playerNameSchema', () => {
  it('accepts Minecraft usernames', () => {
    for (const name of ['Steve', 'alex_99', 'abc', 'a'.repeat(16)]) {
      expect(playerNameSchema.parse(name)).toBe(name)
    }
  })

  it('rejects anything that could change the kick command', () => {
    for (const name of ['ab', 'a'.repeat(17), 'Steve stop', 'Steve\nstop', 'Stéve', '']) {
      expect(() => playerNameSchema.parse(name)).toThrow()
    }
  })
})

describe('content schemas', () => {
  it('validates project refs and file names', () => {
    expect(contentRefSchema.parse({ source: 'hangar', projectId: 'LuckPerms-Supporter' })).toEqual({
      source: 'hangar',
      projectId: 'LuckPerms-Supporter'
    })
    expect(() => contentRefSchema.parse({ source: 'curse', projectId: 'x' })).toThrow()
    expect(() => contentRefSchema.parse({ source: 'modrinth', projectId: '../x' })).toThrow()
    expect(contentFileSchema.parse('sodium-1.jar')).toBe('sodium-1.jar')
    for (const bad of ['../x.jar', 'x.exe', 'CON.jar'])
      expect(() => contentFileSchema.parse(bad)).toThrow()
  })

  it('rejects dot-only ids', () => {
    for (const bad of ['.', '..'])
      expect(() => contentRefSchema.parse({ source: 'modrinth', projectId: bad })).toThrow()
    expect(() => versionIdSchema.parse('..')).toThrow()
    expect(versionIdSchema.parse('v1.2.3')).toBe('v1.2.3')
  })

  it('validates search requests', () => {
    const req = {
      text: ' sodium ',
      sources: ['modrinth', 'hangar'],
      category: 'utility',
      sort: 'downloads',
      cursor: { modrinth: 20, hangar: 'done' }
    }
    expect(contentSearchSchema.parse(req)).toMatchObject({ text: 'sodium' })
    expect(() => contentSearchSchema.parse({ ...req, text: 'x'.repeat(101) })).toThrow()
    expect(() => contentSearchSchema.parse({ ...req, cursor: { modrinth: 10001 } })).toThrow()
  })
})

describe('configFileIdSchema', () => {
  it('accepts allowlisted ids only', () => {
    expect(configFileIdSchema.safeParse('paper-global').success).toBe(true)
    expect(configFileIdSchema.safeParse('../server.properties').success).toBe(false)
  })
})

describe('configChangeSchema', () => {
  it('accepts value edits and raw text', () => {
    expect(
      configChangeSchema.safeParse({
        mode: 'values',
        edits: [
          { path: ['a', 'b'], value: 1 },
          { path: ['c'], value: ['x'] },
          { path: ['d'], value: false }
        ]
      }).success
    ).toBe(true)
    expect(configChangeSchema.safeParse({ mode: 'raw', text: 'a: 1\n' }).success).toBe(true)
  })

  it('rejects empty paths, non-finite numbers and unknown modes', () => {
    expect(
      configChangeSchema.safeParse({ mode: 'values', edits: [{ path: [], value: 1 }] }).success
    ).toBe(false)
    expect(
      configChangeSchema.safeParse({ mode: 'values', edits: [{ path: ['a'], value: Infinity }] })
        .success
    ).toBe(false)
    expect(configChangeSchema.safeParse({ mode: 'delete' }).success).toBe(false)
  })
})

describe('database schemas', () => {
  it('accepts database ids only as uuids', () => {
    expect(dbIdSchema.safeParse('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').success).toBe(true)
    expect(dbIdSchema.safeParse('survival_db').success).toBe(false)
  })

  it('accepts suffixes of 1 to 24 letters, numbers, spaces, hyphens or underscores', () => {
    for (const ok of ['LuckPerms', 'core protect', 'a-b_c', 'x', 'a'.repeat(24)]) {
      expect(dbSuffixSchema.safeParse(ok).success).toBe(true)
    }
    for (const bad of ['', 'a'.repeat(25), 'a;drop', 'a`b', "a'b", 'ä', 'a.b', 'a\nb']) {
      expect(dbSuffixSchema.safeParse(bad).success).toBe(false)
    }
  })

  it('accepts any table name of 1 to 64 characters without control characters', () => {
    const ok = [
      'users',
      'lp_$perm',
      'A1',
      'a'.repeat(64),
      'a b',
      'a`b',
      'a.b',
      'a-b',
      'a?',
      'ä',
      '表'
    ]
    for (const name of [...ok, '😀'.repeat(64)]) {
      expect(dbTableSchema.safeParse(name).success).toBe(true)
    }
    for (const bad of ['', 'a'.repeat(65), 'a\nb', 'a\u0000b', 'a\tb', 'a\u007fb']) {
      expect(dbTableSchema.safeParse(bad).success).toBe(false)
    }
  })

  it('accepts valid row queries and rejects bad page sizes and long search terms', () => {
    expect(dbRowsQuerySchema.safeParse({ offset: 0, limit: 50 }).success).toBe(true)
    expect(dbRowsQuerySchema.safeParse({ offset: 0, limit: 7 }).success).toBe(false)
    expect(
      dbRowsQuerySchema.safeParse({ offset: 0, limit: 50, search: { term: 'a'.repeat(201) } })
        .success
    ).toBe(false)
  })

  it('validates db change lists', () => {
    const upd = { op: 'update', key: { id: '1' }, values: { name: 'x', n: null } }
    const ins = { op: 'insert', values: { name: 'y' } }
    const del = { op: 'delete', key: { id: '2' } }
    expect(dbChangesSchema.safeParse([upd, ins, del]).success).toBe(true)
    expect(dbChangesSchema.safeParse([]).success).toBe(false)
    expect(dbChangesSchema.safeParse(Array(1001).fill(del)).success).toBe(false)
    expect(dbChangesSchema.safeParse([{ op: 'drop', key: { id: '1' } }]).success).toBe(false)
    expect(dbChangesSchema.safeParse([{ ...del, key: { id: null } }]).success).toBe(false)
    expect(dbChangesSchema.safeParse([{ ...upd, values: {} }]).success).toBe(false)
    expect(dbChangesSchema.safeParse([{ ...del, key: {} }]).success).toBe(false)
  })

  it('limits console SQL length', () => {
    expect(dbSqlSchema.safeParse('a'.repeat(100_000)).success).toBe(true)
    expect(dbSqlSchema.safeParse('a'.repeat(100_001)).success).toBe(false)
  })
})

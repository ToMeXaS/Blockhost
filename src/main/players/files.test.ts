import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tempDir } from '../test-utils'
import { readOpNames } from './files'

describe('readOpNames', () => {
  it('lists the names in ops.json', async () => {
    const dir = await tempDir()
    await writeFile(
      join(dir, 'ops.json'),
      JSON.stringify([
        { uuid: 'a', name: 'Steve', level: 4, bypassesPlayerLimit: false },
        { uuid: 'b', name: 'Alex', level: 2 },
        { uuid: 'c' },
        'junk'
      ])
    )
    expect(await readOpNames(dir)).toEqual(['Steve', 'Alex'])
  })

  it('accepts a UTF-8 BOM', async () => {
    const dir = await tempDir()
    await writeFile(join(dir, 'ops.json'), `﻿${JSON.stringify([{ name: 'Steve' }])}`)
    expect(await readOpNames(dir)).toEqual(['Steve'])
  })

  it('is empty when the file is missing, blank, malformed or not a list', async () => {
    const dir = await tempDir()
    expect(await readOpNames(dir)).toEqual([])
    for (const text of ['', '{nope', '{"name":"Steve"}']) {
      await writeFile(join(dir, 'ops.json'), text)
      expect(await readOpNames(dir)).toEqual([])
    }
  })
})

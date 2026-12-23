import { describe, expect, it } from 'vitest'
import { firstFreePort } from './ports'

describe('firstFreePort', () => {
  it('keeps the first port when no server uses it', () => {
    expect(firstFreePort(25565, [{ port: 25570 }])).toBe(25565)
  })

  it('skips every port in a row that is taken', () => {
    expect(firstFreePort(25565, [{ port: 25566 }, { port: 25565 }, { port: 25568 }])).toBe(25567)
  })
})

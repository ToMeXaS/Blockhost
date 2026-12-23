import { describe, expect, it } from 'vitest'
import { findServerSettings, SERVER_SETTINGS, settingTitle } from './settingsIndex'

describe('findServerSettings', () => {
  it('finds settings by title and by the words people use for them', () => {
    expect([...findServerSettings('server name')]).toEqual(['name'])
    expect([...findServerSettings('ram')]).toContain('memory')
    expect([...findServerSettings('motd')]).toEqual(['motd1', 'motd2', 'motdStyle'])
    expect([...findServerSettings('aikar')]).toEqual(['optimizedFlags'])
    expect(findServerSettings('zzz').size).toBe(0)
  })

  it('finds everything in a group by the name of the group', () => {
    const restarts = SERVER_SETTINGS.filter((s) => s.group === 'restarts').map((s) => s.id)
    expect([...findServerSettings('starting and restarting')]).toEqual(restarts)
  })

  it('has unique ids', () => {
    expect(new Set(SERVER_SETTINGS.map((s) => s.id)).size).toBe(SERVER_SETTINGS.length)
    expect(settingTitle('memory')).toBe('Memory')
  })
})

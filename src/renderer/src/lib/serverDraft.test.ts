import { describe, expect, it } from 'vitest'
import type { ServerView } from '../../../shared/types'
import { patchNeedsRestart, serverSettings, settingsPatch, settingsProblem } from './serverDraft'

const server = {
  id: 'a',
  name: 'Survival',
  type: 'paper',
  mcVersion: '26.4.1',
  ramMb: 2048,
  jvmArgs: ['-Da=1', '-Db=2'],
  status: 'stopped'
} as unknown as ServerView
const saved = serverSettings(server)

describe('serverSettings', () => {
  it('fills in the defaults of settings that were never set', () => {
    expect(saved).toMatchObject({
      autoRestart: true,
      startOnLaunch: false,
      confirmStop: true,
      allowControl: false,
      dailyRestart: null,
      diskLimitGb: null,
      javaPath: null,
      optimizedFlags: false,
      jvmArgs: '-Da=1 -Db=2'
    })
  })

  it('reads the disk limit in GB', () => {
    expect(serverSettings({ ...server, diskLimitMb: 20_480 }).diskLimitGb).toBe('20')
  })
})

describe('settingsPatch', () => {
  it('is empty when nothing changed, including spaces around the same value', () => {
    expect(settingsPatch(saved, saved)).toEqual({})
    expect(
      settingsPatch(saved, { ...saved, name: ' Survival ', jvmArgs: ' -Da=1   -Db=2 ' })
    ).toEqual({})
  })

  it('holds only what changed', () => {
    expect(settingsPatch(saved, { ...saved, name: 'Hardcore', ramMb: 4096 })).toEqual({
      name: 'Hardcore',
      ramMb: 4096
    })
  })

  it('turns control by programs on', () => {
    expect(settingsPatch(saved, { ...saved, allowControl: true })).toEqual({ allowControl: true })
  })

  it('turns options on and off again', () => {
    const on = { ...saved, dailyRestart: '05:30', diskLimitGb: '20', javaPath: 'C:/java.exe' }
    expect(settingsPatch(saved, on)).toEqual({
      dailyRestart: { time: '05:30' },
      diskLimitMb: 20_480,
      javaPath: 'C:/java.exe'
    })
    expect(settingsPatch(on, saved)).toEqual({
      dailyRestart: null,
      diskLimitMb: null,
      javaPath: null
    })
  })
})

describe('settingsProblem', () => {
  it('says what stops a save', () => {
    expect(settingsProblem(saved)).toBeUndefined()
    expect(settingsProblem({ ...saved, name: '  ' })).toMatch(/name/)
    expect(settingsProblem({ ...saved, dailyRestart: '' })).toMatch(/time/)
    expect(settingsProblem({ ...saved, diskLimitGb: '0' })).toMatch(/1 to 10240/)
    expect(settingsProblem({ ...saved, diskLimitGb: '1.5' })).toMatch(/1 to 10240/)
    expect(settingsProblem({ ...saved, diskLimitGb: '10240' })).toBeUndefined()
  })
})

describe('patchNeedsRestart', () => {
  it('is only true for how the server is launched', () => {
    expect(patchNeedsRestart({ name: 'x', autoRestart: false, diskLimitMb: null })).toBe(false)
    expect(patchNeedsRestart({ ramMb: 4096 })).toBe(true)
    expect(patchNeedsRestart({ javaPath: null })).toBe(true)
  })
})

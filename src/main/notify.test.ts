import { describe, expect, it, vi } from 'vitest'
import { createCrashNotifier } from './notify'

function setup(opts: { focused?: boolean; autoRestart?: boolean; name?: string | undefined } = {}) {
  const shown: { title: string; body: string; onClick: () => void }[] = []
  const focusServer = vi.fn()
  const notifier = createCrashNotifier({
    show: (title, body, onClick) => shown.push({ title, body, onClick }),
    serverName: () => ('name' in opts ? opts.name : 'Survival'),
    isWindowFocused: () => opts.focused ?? false,
    autoRestartOn: () => opts.autoRestart ?? false,
    focusServer
  })
  return { shown, focusServer, notifier }
}

describe('createCrashNotifier', () => {
  it('stays quiet while the window is focused', () => {
    const { shown, notifier } = setup({ focused: true })
    notifier.onStatus({ serverId: 's1', status: 'crashed' })
    notifier.onAutoRestart({ serverId: 's1', restartAt: null, attempt: 3, gaveUp: true })
    notifier.onAutoRestart({ serverId: 's1', restartAt: null, attempt: 1, error: 'boom' })
    expect(shown).toEqual([])
  })

  it('ignores other statuses', () => {
    const { shown, notifier } = setup()
    notifier.onStatus({ serverId: 's1', status: 'stopped' })
    notifier.onStatus({ serverId: 's1', status: 'running' })
    expect(shown).toEqual([])
  })

  it('says it will restart when auto-restart is on', () => {
    const { shown, notifier } = setup({ autoRestart: true })
    notifier.onStatus({ serverId: 's1', status: 'crashed' })
    expect(shown).toMatchObject([
      { title: 'Survival crashed', body: 'Blockhost will try to restart it.' }
    ])
  })

  it('points to the app when auto-restart is off', () => {
    const { shown, notifier } = setup()
    notifier.onStatus({ serverId: 's1', status: 'crashed' })
    expect(shown).toMatchObject([
      { title: 'Survival crashed', body: 'Open Blockhost to see what happened.' }
    ])
  })

  it('reports giving up', () => {
    const { shown, notifier } = setup()
    notifier.onAutoRestart({ serverId: 's1', restartAt: null, attempt: 3, gaveUp: true })
    expect(shown).toMatchObject([
      {
        title: 'Survival keeps crashing',
        body: 'Auto-restart stopped after 4 crashes in 10 minutes.'
      }
    ])
  })

  it('does not announce the crash that made auto-restart give up', () => {
    const { shown, notifier } = setup({ autoRestart: true })
    notifier.onAutoRestart({ serverId: 's1', restartAt: null, attempt: 3, gaveUp: true })
    notifier.onStatus({ serverId: 's1', status: 'crashed' })
    expect(shown).toHaveLength(1)
    notifier.onStatus({ serverId: 's1', status: 'crashed' })
    expect(shown).toHaveLength(2)
  })

  it('reports a failed restart with its message', () => {
    const { shown, notifier } = setup()
    notifier.onAutoRestart({ serverId: 's1', restartAt: null, attempt: 1, error: 'Port in use' })
    expect(shown).toMatchObject([{ title: "Survival couldn't restart", body: 'Port in use' }])
  })

  it('ignores plain auto-restart progress events', () => {
    const { shown, notifier } = setup()
    notifier.onAutoRestart({ serverId: 's1', restartAt: 123, attempt: 1 })
    expect(shown).toEqual([])
  })

  it('does nothing for an unknown server', () => {
    const { shown, notifier } = setup({ name: undefined })
    notifier.onStatus({ serverId: 'gone', status: 'crashed' })
    expect(shown).toEqual([])
  })

  it('opens the server when the notification is clicked', () => {
    const { shown, focusServer, notifier } = setup()
    notifier.onStatus({ serverId: 's1', status: 'crashed' })
    shown[0]!.onClick()
    expect(focusServer).toHaveBeenCalledWith('s1')
  })

  it('announces a failed automatic backup even while the window is focused', () => {
    const { shown, focusServer, notifier } = setup({ focused: true })
    notifier.onBackupFailed('s1', 'The disk is full')
    expect(shown).toMatchObject([
      { title: "Survival couldn't be backed up", body: 'The disk is full' }
    ])
    shown[0].onClick()
    expect(focusServer).toHaveBeenCalledWith('s1')
  })

  it('says nothing about a backup of a deleted server', () => {
    const { shown, notifier } = setup({ name: undefined })
    notifier.onBackupFailed('s1', 'The disk is full')
    expect(shown).toEqual([])
  })
})

import { describe, expect, it, vi } from 'vitest'
import type { AutoRestartEvent, ServerStatus } from '../../shared/types'
import { AUTO_RESTART_DELAY_MS, CrashWatcher } from './crashWatcher'

function setup(over: Partial<{ enabled: boolean; busy: boolean; startFails: boolean }> = {}) {
  let now = 1_000_000
  const timers: { fn: () => void; at: number; cleared: boolean }[] = []
  const statuses = new Map<string, ServerStatus>([['a', 'crashed']])
  const events: AutoRestartEvent[] = []
  const logs: string[] = []
  const start = vi.fn(async (id: string) => {
    if (over.startFails) throw new Error('Port 25565 is already in use')
    statuses.set(id, 'starting')
  })
  const w = new CrashWatcher({
    enabled: () => over.enabled ?? true,
    status: (id) => statuses.get(id) ?? 'stopped',
    isBusy: () => over.busy ?? false,
    start,
    log: (_id, line) => logs.push(line),
    emit: (e) => events.push(e),
    now: () => now,
    setTimer: (fn, ms) => {
      const t = { fn, at: now + ms, cleared: false }
      timers.push(t)
      return t
    },
    clearTimer: (t) => ((t as { cleared: boolean }).cleared = true)
  })
  const fire = async () => {
    const t = timers.filter((x) => !x.cleared).at(-1)!
    t.cleared = true
    now = t.at
    t.fn()
    await Promise.resolve()
    await Promise.resolve()
  }
  const crash = () => {
    statuses.set('a', 'crashed')
    w.onStatus({ serverId: 'a', status: 'crashed' })
  }
  return {
    w,
    start,
    events,
    logs,
    fire,
    crash,
    statuses,
    advance: (ms: number) => (now += ms),
    timers
  }
}

describe('CrashWatcher', () => {
  it('restarts a crashed server after 5 s', async () => {
    const s = setup()
    s.crash()
    expect(s.events.at(-1)).toMatchObject({ serverId: 'a', attempt: 1 })
    expect(s.events.at(-1)!.restartAt).toBe(1_000_000 + AUTO_RESTART_DELAY_MS)
    expect(s.logs.at(-1)).toContain('attempt 1/3')
    await s.fire()
    expect(s.start).toHaveBeenCalledWith('a')
    expect(s.events.at(-1)).toMatchObject({ restartAt: null })
  })

  it('does nothing when auto-restart is off', () => {
    const s = setup({ enabled: false })
    s.crash()
    expect(s.events).toEqual([])
    expect(s.timers).toEqual([])
  })

  it('gives up on the 4th crash within 10 minutes', async () => {
    const s = setup()
    for (let i = 0; i < 3; i++) {
      s.crash()
      await s.fire()
      s.advance(60_000)
    }
    s.crash()
    expect(s.events.at(-1)).toMatchObject({ gaveUp: true, restartAt: null })
    expect(s.logs.at(-1)).toContain('auto-restart stopped')
    expect(s.start).toHaveBeenCalledTimes(3)
  })

  it('forgets crashes older than 10 minutes', async () => {
    const s = setup()
    for (let i = 0; i < 3; i++) {
      s.crash()
      await s.fire()
      s.advance(5 * 60_000)
    }
    s.crash()
    expect(s.events.at(-1)!.gaveUp).toBeUndefined()
    expect(s.events.at(-1)!.restartAt).not.toBeNull()
  })

  it('cancels when the user starts the server during the delay', () => {
    const s = setup()
    s.crash()
    s.statuses.set('a', 'starting')
    s.w.onStatus({ serverId: 'a', status: 'starting' })
    expect(s.timers.at(-1)!.cleared).toBe(true)
    expect(s.events.at(-1)).toMatchObject({ restartAt: null })
  })

  it('cancel() stops a pending restart', async () => {
    const s = setup()
    s.crash()
    s.w.cancel('a')
    expect(s.timers.at(-1)!.cleared).toBe(true)
    expect(s.w.state('a')).toMatchObject({ restartAt: null })
  })

  it('skips the restart while a backup holds the server', async () => {
    const s = setup({ busy: true })
    s.crash()
    await s.fire()
    expect(s.start).not.toHaveBeenCalled()
  })

  it('reports a failed restart and does not retry', async () => {
    const s = setup({ startFails: true })
    s.crash()
    await s.fire()
    expect(s.logs.at(-1)).toContain('Auto-restart failed: Port 25565')
    expect(s.events.at(-1)).toMatchObject({
      restartAt: null,
      error: 'Port 25565 is already in use'
    })
    expect(s.timers.filter((t) => !t.cleared)).toEqual([])
  })

  it('dispose cancels pending timers so a late timer cannot start a server', async () => {
    const s = setup()
    s.crash()
    const timer = s.timers[0]
    s.w.dispose()
    expect(timer.cleared).toBe(true)
    timer.fn()
    await Promise.resolve()
    await Promise.resolve()
    expect(s.start).not.toHaveBeenCalled()
  })

  it('ignores crashes after dispose', () => {
    const s = setup()
    s.w.dispose()
    s.crash()
    expect(s.timers).toEqual([])
    expect(s.events).toEqual([])
  })
})

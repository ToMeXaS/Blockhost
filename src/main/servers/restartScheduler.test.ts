import { describe, expect, it } from 'vitest'
import type { ServerRecord, ServerStatus } from '../../shared/types'
import { RESTART_WARNINGS, RestartScheduler } from './restartScheduler'

const rec = (extra: Partial<ServerRecord> = {}): ServerRecord => ({
  id: 's1',
  name: 's1',
  type: 'paper',
  mcVersion: '1.21',
  dir: 'C:/s/s1',
  ramMb: 2048,
  port: 25565,
  jvmArgs: [],
  installState: 'ready',
  createdAt: '2026-01-01T00:00:00.000Z',
  dailyRestart: { time: '04:00' },
  ...extra
})

const at = (hh: number, mm: number, ss = 0): number => new Date(2026, 5, 10, hh, mm, ss).getTime()

interface Timer {
  fn: () => void
  at: number
  cleared: boolean
}

function setup(opts: { start: number; online?: number }) {
  let clock = opts.start
  let record: ServerRecord = rec()
  let status: ServerStatus = 'running'
  let busy = false
  let online = opts.online ?? 2
  let sayImpl: () => void = () => {}
  let restartImpl: () => Promise<void> = async () => {}
  const timers: Timer[] = []
  const events: string[] = []
  const logs: string[] = []
  const scheduler = new RestartScheduler({
    servers: () => [record],
    status: () => status,
    isBusy: () => busy,
    onlineCount: async () => online,
    say: (_id, text) => {
      sayImpl()
      events.push(`say:${text}`)
    },
    restart: async () => {
      events.push('restart')
      await restartImpl()
    },
    log: (_id, line) => void logs.push(line),
    now: () => new Date(clock),
    setTimer: (fn, ms) => {
      const t: Timer = { fn, at: clock + ms, cleared: false }
      timers.push(t)
      return t
    },
    clearTimer: (h) => {
      ;(h as Timer).cleared = true
    },
    setTicker: () => ({}),
    clearTicker: () => {}
  })
  const advanceTo = async (t: number): Promise<void> => {
    for (;;) {
      const next = timers.filter((x) => !x.cleared && x.at <= t).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      next.cleared = true
      clock = Math.max(clock, next.at)
      next.fn()
      await new Promise((r) => setImmediate(r))
    }
    clock = t
  }
  return {
    scheduler,
    events,
    logs,
    timers,
    advanceTo,
    setOnline: (n: number) => void (online = n),
    throwOnSay: () => {
      sayImpl = () => {
        throw new Error('NOT_RUNNING')
      }
    },
    /** Jumps the clock (machine sleep) and fires every overdue timer. */
    wake: async (t: number): Promise<void> => {
      clock = t
      for (;;) {
        const next = timers.filter((x) => !x.cleared && x.at <= t).sort((a, b) => a.at - b.at)[0]
        if (!next) break
        next.cleared = true
        next.fn()
        await new Promise((r) => setImmediate(r))
      }
    },
    setClock: (t: number) => void (clock = t),
    setRecord: (r: ServerRecord) => void (record = r),
    setStatus: (s: ServerStatus) => void (status = s),
    setBusy: (b: boolean) => void (busy = b),
    failRestart: () => {
      restartImpl = async () => {
        throw new Error('boom')
      }
    }
  }
}

describe('RestartScheduler', () => {
  it('exposes the warning schedule', () => {
    expect(RESTART_WARNINGS.map((w) => w.beforeMs)).toEqual([300_000, 60_000, 10_000])
  })

  it('warns at 5 min, 1 min and 10 s, then restarts', async () => {
    const h = setup({ start: at(3, 55) })
    await h.scheduler.tick()
    await h.advanceTo(at(3, 59, 59))
    expect(h.events).toEqual([
      'say:Server restarting in 5 minutes.',
      'say:Server restarting in 1 minute.',
      'say:Server restarting in 10 seconds.'
    ])
    await h.advanceTo(at(4, 0))
    expect(h.events.at(-1)).toBe('restart')
    expect(h.logs).toContain('[Blockhost] Daily restart')
  })

  it('restarts an empty server at the due time with no warnings', async () => {
    const h = setup({ start: at(3, 56), online: 0 })
    await h.scheduler.tick()
    await h.advanceTo(at(3, 59, 59))
    expect(h.events).toEqual([])
    await h.advanceTo(at(4, 0))
    expect(h.events).toEqual(['restart'])
  })

  it('skips warnings that have already passed', async () => {
    const h = setup({ start: at(3, 58) })
    await h.scheduler.tick()
    await h.advanceTo(at(4, 0))
    expect(h.events).toEqual([
      'say:Server restarting in 1 minute.',
      'say:Server restarting in 10 seconds.',
      'restart'
    ])
  })

  it('skips today when first seen more than a minute late', async () => {
    const h = setup({ start: at(4, 2) })
    await h.scheduler.tick()
    await h.advanceTo(at(4, 10))
    expect(h.events).toEqual([])
    expect(h.timers).toHaveLength(0)
  })

  it('handles each day once', async () => {
    const h = setup({ start: at(3, 56) })
    await h.scheduler.tick()
    const count = h.timers.length
    h.setClock(at(3, 56, 15))
    await h.scheduler.tick()
    expect(h.timers).toHaveLength(count)
    await h.advanceTo(at(4, 0, 30))
    await h.scheduler.tick()
    await h.advanceTo(at(4, 5))
    expect(h.events.filter((e) => e === 'restart')).toHaveLength(1)
  })

  it('does nothing before the five minute window', async () => {
    const h = setup({ start: at(3, 50) })
    await h.scheduler.tick()
    expect(h.timers).toHaveLength(0)
  })

  it('skips the restart when the server is no longer running', async () => {
    const h = setup({ start: at(3, 56), online: 0 })
    await h.scheduler.tick()
    h.setStatus('stopped')
    await h.advanceTo(at(4, 0))
    expect(h.events).toEqual([])
    expect(h.logs.some((l) => l.startsWith('[Blockhost] Daily restart skipped:'))).toBe(true)
  })

  it('skips the restart while a backup is running', async () => {
    const h = setup({ start: at(3, 56), online: 0 })
    await h.scheduler.tick()
    h.setBusy(true)
    await h.advanceTo(at(4, 0))
    expect(h.events).toEqual([])
    expect(h.logs.some((l) => l.startsWith('[Blockhost] Daily restart skipped:'))).toBe(true)
  })

  it('ignores servers that are not running', async () => {
    const h = setup({ start: at(3, 56) })
    h.setStatus('stopped')
    await h.scheduler.tick()
    expect(h.timers).toHaveLength(0)
  })

  it('logs a failed restart', async () => {
    const h = setup({ start: at(3, 56), online: 0 })
    h.failRestart()
    await h.scheduler.tick()
    await h.advanceTo(at(4, 0))
    expect(h.logs).toContain('[Blockhost] Daily restart failed: boom')
  })

  it('cancels pending timers when the time changes', async () => {
    const h = setup({ start: at(3, 56) })
    await h.scheduler.tick()
    h.setRecord(rec({ dailyRestart: { time: '05:00' } }))
    h.setClock(at(3, 56, 15))
    await h.scheduler.tick()
    await h.advanceTo(at(4, 1))
    expect(h.events).toEqual([])
  })

  it('cancels pending timers when the setting is turned off', async () => {
    const h = setup({ start: at(3, 56) })
    await h.scheduler.tick()
    h.setRecord(rec({ dailyRestart: undefined }))
    h.setClock(at(3, 56, 15))
    await h.scheduler.tick()
    await h.advanceTo(at(4, 1))
    expect(h.events).toEqual([])
  })

  it('stops everything on dispose', async () => {
    const h = setup({ start: at(3, 56) })
    await h.scheduler.tick()
    h.scheduler.dispose()
    await h.advanceTo(at(4, 1))
    expect(h.events).toEqual([])
    await h.scheduler.tick()
    expect(h.timers.filter((t) => !t.cleared)).toHaveLength(0)
  })

  it('does not throw or warn when the server stopped before a warning', async () => {
    const h = setup({ start: at(3, 55) })
    h.throwOnSay()
    await h.scheduler.tick()
    h.setStatus('stopped')
    await h.advanceTo(at(4, 1))
    expect(h.events).toEqual([])
  })

  it('swallows a failing say', async () => {
    const h = setup({ start: at(3, 55) })
    h.throwOnSay()
    await h.scheduler.tick()
    await expect(h.advanceTo(at(3, 59, 59))).resolves.toBeUndefined()
  })

  it('skips the restart and warnings when the clock jumped past them', async () => {
    const h = setup({ start: at(3, 55) })
    await h.scheduler.tick()
    await h.wake(at(4, 30))
    expect(h.events).toEqual([])
    expect(h.logs).toContain(
      '[Blockhost] Daily restart skipped: Blockhost was asleep at the scheduled time.'
    )
  })

  it('warns the day before for a restart just after midnight', async () => {
    const h = setup({ start: at(23, 55) })
    h.setRecord(rec({ dailyRestart: { time: '00:02' } }))
    await h.scheduler.tick()
    expect(h.timers).toHaveLength(0)
    h.setClock(at(23, 57))
    await h.scheduler.tick()
    await h.advanceTo(new Date(2026, 5, 11, 0, 1, 59).getTime())
    expect(h.events).toEqual([
      'say:Server restarting in 5 minutes.',
      'say:Server restarting in 1 minute.',
      'say:Server restarting in 10 seconds.'
    ])
    await h.advanceTo(new Date(2026, 5, 11, 0, 2).getTime())
    expect(h.events.at(-1)).toBe('restart')
  })

  it('warns when a player joins an empty server before a warning', async () => {
    const h = setup({ start: at(3, 55), online: 0 })
    await h.scheduler.tick()
    await h.advanceTo(at(3, 58))
    expect(h.events).toEqual([])
    h.setOnline(1)
    await h.advanceTo(at(3, 59, 59))
    expect(h.events).toEqual([
      'say:Server restarting in 1 minute.',
      'say:Server restarting in 10 seconds.'
    ])
  })

  it('does nothing at fire time when the setting changed', async () => {
    const h = setup({ start: at(3, 56), online: 0 })
    await h.scheduler.tick()
    h.setRecord(rec({ dailyRestart: { time: '05:00' } }))
    await h.advanceTo(at(4, 0))
    expect(h.events).toEqual([])
    expect(h.logs).toEqual([])
  })

  it('does not restart after dispose', async () => {
    const h = setup({ start: at(3, 56), online: 0 })
    await h.scheduler.tick()
    h.scheduler.dispose()
    await h.wake(at(4, 0))
    expect(h.events).toEqual([])
  })
})

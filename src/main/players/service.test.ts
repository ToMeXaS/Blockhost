import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServerRecord, ServerStatus } from '../../shared/types'
import { AppError } from '../errors'
import { tempDir } from '../test-utils'
import { PlayerService, type WatchFn } from './service'

const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const NOW = new Date('2026-10-18T14:03:00Z')

async function setup(status: ServerStatus = 'stopped') {
  const dir = join(await tempDir(), 'srv')
  await mkdir(dir)
  const rec = { id: ID, dir } as ServerRecord
  const processes = {
    status: vi.fn((): ServerStatus => status),
    sendCommand: vi.fn(),
    sendQuietCommand: vi.fn()
  }
  const watchers: { dir: string; onChange: (f: string | null) => void; close: () => void }[] = []
  const watch: WatchFn = (watchDir, onChange) => {
    const w = { dir: watchDir, onChange, close: vi.fn() }
    watchers.push(w)
    return w
  }
  const emit = vi.fn()
  const service = new PlayerService({
    store: { get: () => rec },
    processes,
    watch,
    emit,
    now: () => NOW,
    debounceMs: 500
  })
  return { dir, processes, watchers, emit, service }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('PlayerService kick', () => {
  it('kicks while running, returns the snapshot and schedules a resync', async () => {
    vi.useFakeTimers()
    const { service, processes, emit } = await setup('running')
    const players = await service.kick(ID, 'Steve')
    expect(processes.sendCommand).toHaveBeenCalledWith(ID, 'kick Steve')
    expect(players.online).toEqual([])
    expect(emit).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    expect(emit).toHaveBeenCalledWith({ serverId: ID })
  })

  it('refuses unless the server is running', async () => {
    for (const status of ['stopped', 'starting', 'stopping', 'crashed'] as const) {
      const { service, processes } = await setup(status)
      await expect(service.kick(ID, 'Steve')).rejects.toMatchObject({
        code: 'SERVER_NOT_RUNNING'
      })
      expect(processes.sendCommand).not.toHaveBeenCalled()
    }
  })
})

describe('PlayerService operators', () => {
  it('reports the names in ops.json, whether or not the server runs', async () => {
    const { service, dir } = await setup('stopped')
    await writeFile(join(dir, 'ops.json'), JSON.stringify([{ uuid: 'u', name: 'Steve', level: 4 }]))
    expect((await service.getPlayers(ID)).ops).toEqual(['Steve'])
  })
})

describe('PlayerService events', () => {
  it('tracks log lines while running', async () => {
    const { service, emit } = await setup('running')
    service.onLog({ serverId: ID, lines: ['[14:03:00 INFO]: Steve joined the game'] })
    expect(emit).toHaveBeenCalledWith({ serverId: ID })
    expect((await service.getPlayers(ID)).online).toEqual(['Steve'])
  })

  it('resyncs with a quiet `list` when a caller looks at a running server, throttled to once per 30s', async () => {
    const dir = join(await tempDir(), 'srv')
    await mkdir(dir)
    const rec = { id: ID, dir } as ServerRecord
    const processes = {
      status: vi.fn((): ServerStatus => 'running'),
      sendCommand: vi.fn(),
      sendQuietCommand: vi.fn()
    }
    let now = NOW
    const service = new PlayerService({
      store: { get: () => rec },
      processes,
      watch: () => ({ close: vi.fn() }),
      emit: vi.fn(),
      now: () => now
    })

    await service.getPlayers(ID)
    const lists = () => processes.sendQuietCommand.mock.calls.filter(([, cmd]) => cmd === 'list')
    expect(lists()).toEqual([[ID, 'list', expect.any(Function)]])
    expect(processes.sendCommand).not.toHaveBeenCalled()

    await service.getPlayers(ID)
    expect(lists()).toHaveLength(1) // still within the 30s window

    now = new Date(now.getTime() + 30_000)
    await service.getPlayers(ID)
    expect(lists()).toHaveLength(2)
  })

  it('asks quietly which dimension each online player is in and reports the replies', async () => {
    const { processes, dir } = await setup('running')
    const rec = { id: ID, dir, mcVersion: '1.21.1' } as ServerRecord
    const quiet = new PlayerService({
      store: { get: () => rec },
      processes,
      watch: () => ({ close: vi.fn() }),
      emit: vi.fn(),
      now: () => NOW
    })
    quiet.onLog({ serverId: ID, lines: ['[14:03:00 INFO]: Steve joined the game'] })
    await quiet.getPlayers(ID)
    expect(processes.sendQuietCommand).toHaveBeenCalledWith(
      ID,
      'data get entity Steve Dimension',
      expect.any(Function)
    )
    quiet.onQuietLine(
      ID,
      '[14:03:01 INFO]: Steve has the following entity data: "minecraft:the_nether"'
    )
    expect((await quiet.getPlayers(ID)).dimensions).toEqual({ Steve: 'minecraft:the_nether' })
  })

  it('does not resync `list` when a caller looks at a server that is not running', async () => {
    const { service, processes } = await setup('stopped')
    await service.getPlayers(ID)
    expect(processes.sendCommand).not.toHaveBeenCalled()
    expect(processes.sendQuietCommand).not.toHaveBeenCalled()
  })

  it('reports no one online unless running', async () => {
    const { service, processes } = await setup('running')
    service.onLog({ serverId: ID, lines: ['[14:03:00 INFO]: Steve joined the game'] })
    processes.status.mockReturnValue('stopping')
    expect((await service.getPlayers(ID)).online).toEqual([])
  })

  it('watches list files while up, debounced, and stops on exit', async () => {
    vi.useFakeTimers()
    const { service, watchers, emit, dir } = await setup('running')
    service.onStatus({ serverId: ID, status: 'starting' })
    expect(watchers).toHaveLength(1)
    expect(watchers[0].dir).toBe(dir)

    watchers[0].onChange('ops.json')
    watchers[0].onChange('ops.json')
    watchers[0].onChange('world') // ignored
    vi.advanceTimersByTime(499)
    expect(emit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(emit).toHaveBeenCalledTimes(1)

    service.onStatus({ serverId: ID, status: 'running' })
    expect(watchers).toHaveLength(1) // not watched twice

    watchers[0].onChange(null)
    service.onStatus({ serverId: ID, status: 'stopped' })
    expect(watchers[0].close).toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(emit).toHaveBeenCalledTimes(1) // pending debounce was cancelled
  })

  it('clears the online set when the server stops', async () => {
    const { service, processes } = await setup('running')
    service.onLog({ serverId: ID, lines: ['[14:03:00 INFO]: Steve joined the game'] })
    service.onStatus({ serverId: ID, status: 'crashed' })
    expect((await service.getPlayers(ID)).online).toEqual([])
    processes.status.mockReturnValue('running')
    expect((await service.getPlayers(ID)).online).toEqual([])
  })

  it('keeps going if `list` cannot be sent', async () => {
    const { service, processes } = await setup('running')
    processes.sendCommand.mockImplementation(() => {
      throw new AppError('NOT_RUNNING', 'The server is not running')
    })
    await expect(service.getPlayers(ID)).resolves.toBeDefined()
  })
})

import { describe, expect, it, vi } from 'vitest'
import type { ServerRecord } from '../../shared/types'
import { startOnLaunch } from './autoStart'

const rec = (id: string, extra: Partial<ServerRecord> = {}): ServerRecord => ({
  id,
  name: id,
  type: 'paper',
  mcVersion: '1.21',
  dir: `C:/s/${id}`,
  ramMb: 2048,
  port: 25565,
  jvmArgs: [],
  installState: 'ready',
  createdAt: '2026-01-01T00:00:00.000Z',
  ...extra
})

describe('startOnLaunch', () => {
  it('starts only enabled, ready servers in list order', async () => {
    const started: string[] = []
    await startOnLaunch({
      servers: () => [
        rec('a', { startOnLaunch: true }),
        rec('b'),
        rec('c', { startOnLaunch: false }),
        rec('d', { startOnLaunch: true, installState: 'failed' }),
        rec('e', { startOnLaunch: true })
      ],
      start: async (id) => {
        started.push(id)
      },
      onError: vi.fn()
    })
    expect(started).toEqual(['a', 'e'])
  })

  it('reports a failure and continues with the next server', async () => {
    const started: string[] = []
    const onError = vi.fn()
    await startOnLaunch({
      servers: () => [rec('a', { startOnLaunch: true }), rec('b', { startOnLaunch: true })],
      start: async (id) => {
        started.push(id)
        if (id === 'a') throw new Error('port in use')
      },
      onError
    })
    expect(started).toEqual(['a', 'b'])
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith('a', 'port in use')
  })
})

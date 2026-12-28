import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { ServerRecord, ServerStatus } from '../../shared/types'
import { AppError } from '../errors'
import { tempDir } from '../test-utils'
import { readPropertiesFile, writePropertiesFile } from './properties'
import { dbHoldFor, ServerService, type ServerServiceDeps } from './service'
import { ServerStore } from './store'

const ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

async function setup(extra: Partial<ServerServiceDeps> = {}) {
  const root = await tempDir()
  const store = new ServerStore(join(root, 'servers.json'))
  await store.load()
  const dir = join(root, 'srv')
  await mkdir(dir)
  const rec: ServerRecord = {
    id: ID,
    name: 'Survival',
    type: 'paper',
    mcVersion: '26.3',
    dir,
    ramMb: 2048,
    port: 25565,
    jvmArgs: [],
    launch: { args: ['-jar', 'server.jar'] },
    installState: 'ready',
    createdAt: '2026-10-17T12:00:00.000Z'
  }
  await store.add(rec)
  const processes = {
    status: vi.fn((): ServerStatus => 'stopped'),
    isActive: vi.fn(() => false),
    start: vi.fn(),
    stop: vi.fn(),
    kill: vi.fn(async () => {}),
    waitForExit: vi.fn(async () => true),
    sendCommand: vi.fn(),
    getLog: vi.fn((): string[] => []),
    runningSince: vi.fn((): number | undefined => undefined)
  }
  const installer = { create: vi.fn(), retry: vi.fn(), isInstalling: vi.fn(() => false) }
  const java = {
    forStart: vi.fn(async () => 'C:/java/bin/java.exe'),
    requiredMajor: vi.fn(async () => 25)
  }
  const probeJava = vi.fn(async (): Promise<number | null> => 25)
  const isPortFree = vi.fn(async () => true)
  const removeDir = vi.fn(async () => {})
  const folderBytes = vi.fn(async () => 0)
  const service = new ServerService({
    store,
    installer,
    processes,
    java,
    probeJava,
    isPortFree,
    removeDir,
    folderBytes,
    ...extra
  })
  return {
    store,
    dir,
    rec,
    processes,
    installer,
    java,
    probeJava,
    isPortFree,
    removeDir,
    folderBytes,
    service
  }
}

describe('ServerService', () => {
  it('includes when a running server came up', async () => {
    const { processes, service } = await setup()
    processes.status.mockReturnValue('running')
    processes.runningSince.mockReturnValue(1234)
    expect(service.list()).toEqual([expect.objectContaining({ id: ID, runningSince: 1234 })])
  })

  it('lists servers with their live status', async () => {
    const { processes, service } = await setup()
    processes.status.mockReturnValue('running')
    expect(service.list()).toEqual([expect.objectContaining({ id: ID, status: 'running' })])
  })

  it('starts a ready server with the resolved Java', async () => {
    const { processes, service } = await setup()
    await service.start(ID)
    expect(processes.start).toHaveBeenCalledWith(
      expect.objectContaining({ id: ID }),
      'C:/java/bin/java.exe'
    )
  })

  it('refuses to start when the port is taken', async () => {
    const { processes, isPortFree, service } = await setup()
    isPortFree.mockResolvedValue(false)
    await expect(service.start(ID)).rejects.toMatchObject({
      code: 'PORT_IN_USE',
      details: { port: 25565 }
    })
    expect(processes.start).not.toHaveBeenCalled()
  })

  it('refuses to start when the folder is at its disk limit', async () => {
    const { store, processes, folderBytes, service } = await setup()
    await store.update(ID, { diskLimitMb: 1024 })
    folderBytes.mockResolvedValue(1024 ** 3)
    await expect(service.start(ID)).rejects.toMatchObject({
      code: 'DISK_LIMIT',
      details: { usedBytes: 1024 ** 3, limitBytes: 1024 ** 3 }
    })
    expect(processes.start).not.toHaveBeenCalled()
  })

  it('starts when under the disk limit, and skips measuring without one', async () => {
    const { store, processes, folderBytes, service } = await setup()
    await service.start(ID)
    expect(folderBytes).not.toHaveBeenCalled()
    await store.update(ID, { diskLimitMb: 1024 })
    folderBytes.mockResolvedValue(1024 ** 3 - 1)
    await service.start(ID)
    expect(processes.start).toHaveBeenCalledTimes(2)
  })

  it('sets and clears the disk limit', async () => {
    const { service } = await setup()
    const set = await service.update(ID, { diskLimitMb: 10_240 })
    expect(set.server.diskLimitMb).toBe(10_240)
    const kept = await service.update(ID, { ramMb: 4096 })
    expect(kept.server.diskLimitMb).toBe(10_240)
    const cleared = await service.update(ID, { diskLimitMb: null })
    expect(cleared.server.diskLimitMb).toBeUndefined()
  })

  it('stores the auto-restart toggle', async () => {
    const { service } = await setup()
    const off = await service.update(ID, { autoRestart: false })
    expect(off.server.autoRestart).toBe(false)
  })

  it('stores the behavior settings and removes the daily restart with null', async () => {
    const { service } = await setup()
    const set = await service.update(ID, {
      startOnLaunch: true,
      optimizedFlags: true,
      confirmStop: false,
      dailyRestart: { time: '04:30' }
    })
    expect(set.server).toMatchObject({
      startOnLaunch: true,
      optimizedFlags: true,
      confirmStop: false,
      dailyRestart: { time: '04:30' }
    })
    const kept = await service.update(ID, { ramMb: 4096 })
    expect(kept.server.dailyRestart).toEqual({ time: '04:30' })
    const cleared = await service.update(ID, { dailyRestart: null })
    expect(cleared.server.dailyRestart).toBeUndefined()
  })

  it('stores the control toggle', async () => {
    const { service } = await setup()
    const on = await service.update(ID, { allowControl: true })
    expect(on.server.allowControl).toBe(true)
  })

  it('stores the UPnP toggle and reports the change', async () => {
    const onUpdated = vi.fn()
    const { service } = await setup({ onUpdated })
    const on = await service.update(ID, { upnp: true })
    expect(on.server.upnp).toBe(true)
    expect(onUpdated).toHaveBeenCalledTimes(1)
    const [before, after] = onUpdated.mock.calls[0]
    expect(before.upnp).toBeUndefined()
    expect(after.upnp).toBe(true)
  })

  it('refuses to start an unfinished install', async () => {
    const { store, service } = await setup()
    await store.update(ID, { installState: 'failed' })
    await expect(service.start(ID)).rejects.toMatchObject({ code: 'NOT_INSTALLED' })
  })

  it('propagates JAVA_MISSING from the resolver', async () => {
    const { java, service } = await setup()
    java.forStart.mockRejectedValue(
      new AppError('JAVA_MISSING', 'Java 25 is not installed', { major: 25 })
    )
    await expect(service.start(ID)).rejects.toMatchObject({ code: 'JAVA_MISSING' })
  })

  it('stop cancels a pending auto-restart', async () => {
    const cancelAutoRestart = vi.fn()
    const { service } = await setup({ cancelAutoRestart })
    service.stop(ID)
    expect(cancelAutoRestart).toHaveBeenCalledWith(ID)
  })

  it('turning auto-restart off cancels a pending restart', async () => {
    const cancelAutoRestart = vi.fn()
    const { service } = await setup({ cancelAutoRestart })
    await service.update(ID, { autoRestart: true })
    expect(cancelAutoRestart).not.toHaveBeenCalled()
    await service.update(ID, { autoRestart: false })
    expect(cancelAutoRestart).toHaveBeenCalledWith(ID)
  })

  it('restart cancels a pending auto-restart', async () => {
    const cancelAutoRestart = vi.fn()
    const { service } = await setup({ cancelAutoRestart })
    await service.restart(ID)
    expect(cancelAutoRestart).toHaveBeenCalledWith(ID)
  })

  it('restart stops, waits, then starts', async () => {
    const { processes, service } = await setup()
    processes.isActive.mockReturnValueOnce(true).mockReturnValue(false)
    await service.restart(ID)
    expect(processes.stop).toHaveBeenCalledWith(ID)
    expect(processes.waitForExit).toHaveBeenCalledWith(ID, 120_000)
    expect(processes.start).toHaveBeenCalled()
  })

  it('restart still starts a server that stops late, and says it is waiting', async () => {
    const onRestartSlow = vi.fn()
    const { processes, service } = await setup({ onRestartSlow })
    processes.isActive.mockReturnValueOnce(true).mockReturnValue(false)
    processes.waitForExit.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await service.restart(ID)
    expect(onRestartSlow).toHaveBeenCalledWith(ID)
    expect(processes.start).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['stopped', (s: ServerService) => s.stop(ID)],
    ['killed', (s: ServerService) => s.kill(ID)],
    ['shut down by quitting', (s: ServerService) => s.cancelRestarts()]
  ])('a waiting restart does not start a server that is %s meanwhile', async (_, act) => {
    const { processes, service } = await setup()
    let exited = (_stopped: boolean): void => {}
    processes.isActive.mockReturnValueOnce(true).mockReturnValue(false)
    processes.waitForExit.mockReturnValueOnce(new Promise((resolve) => (exited = resolve)))
    const restarting = service.restart(ID)
    await act(service)
    exited(true)
    await restarting
    expect(processes.start).not.toHaveBeenCalled()
  })

  it('restart fails with STOP_TIMEOUT if the server will not stop', async () => {
    const { processes, service } = await setup()
    processes.isActive.mockReturnValue(true)
    processes.waitForExit.mockResolvedValue(false)
    await expect(service.restart(ID)).rejects.toMatchObject({ code: 'STOP_TIMEOUT' })
    expect(processes.start).not.toHaveBeenCalled()
  })

  it('rejects a custom Java path that did not come from the picker', async () => {
    const { service } = await setup()
    await expect(service.update(ID, { javaPath: 'C:/evil.exe' })).rejects.toMatchObject({
      code: 'JAVA_NOT_APPROVED'
    })
  })

  it('accepts an approved Java path and warns when it is too old', async () => {
    const { probeJava, service } = await setup()
    probeJava.mockResolvedValue(17)
    service.approveJavaPath('D:/jdk17/bin/java.exe')
    const result = await service.update(ID, { javaPath: 'D:/jdk17/bin/java.exe' })
    expect(result.server.javaPath).toBe('D:/jdk17/bin/java.exe')
    expect(result.warning).toContain('Java 25')
    const cleared = await service.update(ID, { javaPath: null })
    expect(cleared.server.javaPath).toBeUndefined()
  })

  it('rejects an approved Java path that does not run', async () => {
    const { probeJava, service } = await setup()
    probeJava.mockResolvedValue(null)
    service.approveJavaPath('D:/broken.exe')
    await expect(service.update(ID, { javaPath: 'D:/broken.exe' })).rejects.toMatchObject({
      code: 'JAVA_INVALID'
    })
  })

  it('writes a changed port into server.properties', async () => {
    const { dir, service } = await setup()
    const result = await service.update(ID, { port: 25570, ramMb: 4096 })
    expect(result.server).toMatchObject({ port: 25570, ramMb: 4096 })
    expect(await readPropertiesFile(dir)).toEqual([{ key: 'server-port', value: '25570' }])
  })

  it('rejects renaming to an existing name', async () => {
    const { store, rec, service } = await setup()
    await store.add({ ...rec, id: 'other', name: 'Creative', dir: 'C:/x' })
    await expect(service.update(ID, { name: 'creative' })).rejects.toMatchObject({
      code: 'NAME_TAKEN'
    })
  })

  it('syncs server-port from properties back to the record', async () => {
    const { store, dir, service } = await setup()
    await writePropertiesFile(dir, [{ key: 'server-port', value: '25580' }])
    await service.writeProperties(ID, [{ key: 'server-port', value: '25590' }])
    expect(store.get(ID).port).toBe(25590)
  })

  it('removes a server but keeps its files when asked', async () => {
    const { store, removeDir, service } = await setup()
    await service.remove(ID, true)
    expect(store.list()).toEqual([])
    expect(removeDir).not.toHaveBeenCalled()
  })

  it('removes a server and deletes its folder', async () => {
    const { store, dir, removeDir, service } = await setup()
    await service.remove(ID, false)
    expect(store.list()).toEqual([])
    expect(removeDir).toHaveBeenCalledWith(dir)
  })

  it('refuses to remove a running or installing server', async () => {
    const { processes, installer, service } = await setup()
    processes.isActive.mockReturnValue(true)
    await expect(service.remove(ID, false)).rejects.toMatchObject({ code: 'SERVER_RUNNING' })
    processes.isActive.mockReturnValue(false)
    installer.isInstalling.mockReturnValue(true)
    await expect(service.remove(ID, false)).rejects.toMatchObject({ code: 'INSTALLING' })
  })

  it('calls onRemoved with the deleted record', async () => {
    const {
      store,
      rec,
      processes,
      installer,
      java,
      probeJava,
      isPortFree,
      removeDir,
      folderBytes
    } = await setup()
    const onRemoved = vi.fn()
    const service = new ServerService({
      store,
      installer,
      processes,
      java,
      probeJava,
      isPortFree,
      removeDir,
      folderBytes,
      onRemoved
    })
    await service.remove(rec.id, true)
    expect(onRemoved).toHaveBeenCalledWith(expect.objectContaining({ id: rec.id, name: rec.name }))
  })
})

describe('ServerService and backups', () => {
  it('refuses to start, stop or restart while a backup runs', async () => {
    const { processes, service } = await setup({ isBackupBusy: () => true })
    await expect(service.start(ID)).rejects.toMatchObject({ code: 'BACKUP_BUSY' })
    expect(() => service.stop(ID)).toThrow(expect.objectContaining({ code: 'BACKUP_BUSY' }))
    await expect(service.restart(ID)).rejects.toMatchObject({ code: 'BACKUP_BUSY' })
    expect(processes.start).not.toHaveBeenCalled()
    expect(processes.stop).not.toHaveBeenCalled()
  })

  it('refuses to delete a server while a backup runs', async () => {
    const { store, service } = await setup({ isBackupBusy: () => true })
    await expect(service.remove(ID, true)).rejects.toMatchObject({ code: 'BACKUP_BUSY' })
    expect(store.list()).toHaveLength(1)
  })

  it('deletes backups with the server only when asked', async () => {
    const removeBackups = vi.fn(async () => {})
    const first = await setup({ removeBackups })
    await first.service.remove(ID, true, false)
    expect(removeBackups).not.toHaveBeenCalled()
    const second = await setup({ removeBackups })
    await second.service.remove(ID, true, true)
    expect(removeBackups).toHaveBeenCalledWith(ID)
  })

  it('saves backup settings from a patch', async () => {
    const { service } = await setup()
    const result = await service.update(ID, { backup: { intervalHours: 6, keep: 5 } })
    expect(result.server.backup).toEqual({ intervalHours: 6, keep: 5 })
  })
})

describe('ServerService and databases', () => {
  it('builds a hold only for servers that have databases', async () => {
    const release = vi.fn()
    const hold = vi.fn(async () => release)
    const dbHold = dbHoldFor((id) => id === ID, hold)
    expect(await dbHold('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')).toBeNull()
    expect(hold).not.toHaveBeenCalled()
    expect(await dbHold(ID)).toBe(release)
    expect(hold).toHaveBeenCalledWith(`server:${ID}`)
  })

  it('holds the database engine before starting the process', async () => {
    const order: string[] = []
    const dbHold = vi.fn(async () => {
      order.push('hold')
      return () => {}
    })
    const { processes, service } = await setup({ dbHold })
    processes.start.mockImplementation(() => void order.push('start'))
    await service.start(ID)
    expect(dbHold).toHaveBeenCalledWith(ID)
    expect(order).toEqual(['hold', 'start'])
  })

  it('does not hold the engine when an earlier check fails', async () => {
    const dbHold = vi.fn(async () => () => {})
    const { isPortFree, service } = await setup({ dbHold })
    isPortFree.mockResolvedValue(false)
    await expect(service.start(ID)).rejects.toMatchObject({ code: 'PORT_IN_USE' })
    expect(dbHold).not.toHaveBeenCalled()
  })

  it('does not start the server when the engine fails to start', async () => {
    const dbHold = vi.fn(async () => {
      throw new AppError('DB_START_FAILED', 'The database engine could not start: boom')
    })
    const { processes, service } = await setup({ dbHold })
    await expect(service.start(ID)).rejects.toMatchObject({ code: 'DB_START_FAILED' })
    expect(processes.start).not.toHaveBeenCalled()
  })

  it('starts normally when the server has no databases', async () => {
    const { processes, service } = await setup({ dbHold: async () => null })
    await service.start(ID)
    expect(processes.start).toHaveBeenCalled()
    expect(() => service.onStatus({ serverId: ID, status: 'stopped' })).not.toThrow()
  })

  it.each(['stopped', 'crashed'] as const)(
    'releases the hold once the server is %s',
    async (status) => {
      const release = vi.fn()
      const { service } = await setup({ dbHold: async () => release })
      await service.start(ID)
      service.onStatus({ serverId: ID, status: 'starting' })
      service.onStatus({ serverId: ID, status: 'running' })
      service.onStatus({ serverId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', status })
      expect(release).not.toHaveBeenCalled()
      service.onStatus({ serverId: ID, status })
      service.onStatus({ serverId: ID, status })
      expect(release).toHaveBeenCalledTimes(1)
    }
  )

  it('releases the hold when the process fails to start', async () => {
    const release = vi.fn()
    const { processes, service } = await setup({ dbHold: async () => release })
    processes.start.mockImplementation(() => {
      throw new Error('spawn failed')
    })
    await expect(service.start(ID)).rejects.toThrow('spawn failed')
    expect(release).toHaveBeenCalledTimes(1)
    service.onStatus({ serverId: ID, status: 'stopped' })
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('drops a leftover hold when the server starts again', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const dbHold = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    const { service } = await setup({ dbHold })
    await service.start(ID)
    await service.start(ID)
    expect(first).toHaveBeenCalledTimes(1)
    service.onStatus({ serverId: ID, status: 'stopped' })
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('keeps the running hold when a duplicate start fails', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const dbHold = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    const { processes, service } = await setup({ dbHold })
    await service.start(ID)
    processes.start.mockImplementation(() => {
      throw new AppError('ALREADY_RUNNING', 'The server is already running')
    })
    await expect(service.start(ID)).rejects.toMatchObject({ code: 'ALREADY_RUNNING' })
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
    service.onStatus({ serverId: ID, status: 'stopped' })
    expect(first).toHaveBeenCalledTimes(1)
  })

  it('deletes databases with the server only when asked', async () => {
    const removeDatabases = vi.fn(async () => {})
    const first = await setup({ removeDatabases })
    await first.service.remove(ID, true, false)
    expect(removeDatabases).not.toHaveBeenCalled()
    const second = await setup({ removeDatabases })
    await second.service.remove(ID, false, false, true)
    expect(removeDatabases).toHaveBeenCalledWith(ID)
    expect(second.store.list()).toEqual([])
    expect(removeDatabases.mock.invocationCallOrder[0]).toBeLessThan(
      second.removeDir.mock.invocationCallOrder[0]
    )
  })

  it('deletes the databases first and keeps the server when that fails', async () => {
    const removeDatabases = vi.fn(async () => {
      throw new AppError('DB_FAILED', 'Could not remove 1 of 1 databases for this server.')
    })
    const onRemoved = vi.fn()
    const removeBackups = vi.fn(async () => {})
    const { store, removeDir, service } = await setup({ removeDatabases, onRemoved, removeBackups })
    await expect(service.remove(ID, false, true, true)).rejects.toMatchObject({ code: 'DB_FAILED' })
    expect(store.list()).toHaveLength(1)
    expect(onRemoved).not.toHaveBeenCalled()
    expect(removeDir).not.toHaveBeenCalled()
    expect(removeBackups).not.toHaveBeenCalled()
  })

  it('holds the engine for a running server that gets its first database', async () => {
    const release = vi.fn()
    const dbHold = vi.fn(async () => release)
    const { processes, service } = await setup({ dbHold })
    processes.isActive.mockReturnValue(true)
    await service.onDatabaseCreated(ID)
    expect(dbHold).toHaveBeenCalledWith(ID)
    service.onStatus({ serverId: ID, status: 'stopped' })
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('takes no hold for a stopped server when a database is created', async () => {
    const dbHold = vi.fn(async () => () => {})
    const { service } = await setup({ dbHold })
    await service.onDatabaseCreated(ID)
    expect(dbHold).not.toHaveBeenCalled()
  })

  it('takes no second hold for a server that already holds the engine', async () => {
    const release = vi.fn()
    const dbHold = vi.fn(async () => release)
    const { processes, service } = await setup({ dbHold })
    await service.start(ID)
    processes.isActive.mockReturnValue(true)
    await service.onDatabaseCreated(ID)
    expect(dbHold).toHaveBeenCalledTimes(1)
    service.onStatus({ serverId: ID, status: 'stopped' })
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('lets go of a late hold if the server stopped while it was being taken', async () => {
    let finish: (r: () => void) => void = () => {}
    const release = vi.fn()
    const dbHold = vi.fn(() => new Promise<() => void>((resolve) => (finish = resolve)))
    const { processes, service } = await setup({ dbHold })
    processes.isActive.mockReturnValue(true)
    const pending = service.onDatabaseCreated(ID)
    processes.isActive.mockReturnValue(false)
    finish(release)
    await pending
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('does not fail when the hold for a new database cannot be taken', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dbHold = vi.fn(async () => {
      throw new AppError('DB_START_FAILED', 'boom')
    })
    const { processes, service } = await setup({ dbHold })
    processes.isActive.mockReturnValue(true)
    await expect(service.onDatabaseCreated(ID)).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

import { describe, expect, it, vi } from 'vitest'
import type { ServerStatus } from '../shared/types'
import { trayMenu, trayTooltip, type TrayActions } from './tray'

const server = (id: string, name: string, status: ServerStatus) => ({ id, name, status })

const actions = (): TrayActions => ({
  open: vi.fn(),
  openServer: vi.fn(),
  stopServer: vi.fn(),
  quit: vi.fn()
})

describe('trayMenu', () => {
  it('offers only opening and quitting when nothing runs', () => {
    const menu = trayMenu([server('a', 'Survival', 'stopped')], actions())
    expect(menu.map((i) => i.label ?? i.type)).toEqual(['Open Blockhost', 'separator', 'Quit'])
  })

  it('lists each active server with its state', () => {
    const menu = trayMenu(
      [
        server('a', 'Survival', 'running'),
        server('b', 'Creative', 'crashed'),
        server('c', 'Lobby', 'starting')
      ],
      actions()
    )
    expect(menu.map((i) => i.label ?? i.type)).toEqual([
      'Open Blockhost',
      'separator',
      'Survival (running)',
      'Lobby (starting)',
      'separator',
      'Quit'
    ])
  })

  it('opens and stops the server that was picked', () => {
    const act = actions()
    const [, , item] = trayMenu([server('a', 'Survival', 'running')], act)
    const [open, stop] = item!.submenu as { label: string; click: () => void }[]
    expect([open!.label, stop!.label]).toEqual(['Open', 'Stop'])
    open!.click()
    stop!.click()
    expect(act.openServer).toHaveBeenCalledWith('a')
    expect(act.stopServer).toHaveBeenCalledWith('a')
  })

  it("can't stop a server that is already stopping", () => {
    const [, , item] = trayMenu([server('a', 'Survival', 'stopping')], actions())
    expect((item!.submenu as { enabled?: boolean }[])[1]!.enabled).toBe(false)
  })

  it('keeps an ampersand in a server name visible', () => {
    const [, , item] = trayMenu([server('a', 'Tom & Co', 'running')], actions())
    expect(item!.label).toBe('Tom && Co (running)')
  })
})

describe('trayTooltip', () => {
  it('counts the servers that are up', () => {
    expect(trayTooltip([])).toBe('Blockhost')
    expect(trayTooltip([server('a', 'A', 'running')])).toBe('Blockhost, 1 server running')
    expect(trayTooltip([server('a', 'A', 'running'), server('b', 'B', 'starting')])).toBe(
      'Blockhost, 2 servers running'
    )
  })
})

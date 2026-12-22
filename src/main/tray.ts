import type { MenuItemConstructorOptions } from 'electron'
import type { ServerView } from '../shared/types'

export interface TrayActions {
  open(): void
  openServer(id: string): void
  stopServer(id: string): void
  quit(): void
}

type TrayServer = Pick<ServerView, 'id' | 'name' | 'status'>

const isUp = (s: TrayServer): boolean => s.status !== 'stopped' && s.status !== 'crashed'

/** Windows reads a single `&` in a menu as a shortcut marker and drops it. */
const plain = (text: string): string => text.replaceAll('&', '&&')

/** The tray icon's right-click menu. */
export function trayMenu(
  servers: TrayServer[],
  actions: TrayActions
): MenuItemConstructorOptions[] {
  const active = servers.filter(isUp)
  return [
    { label: 'Open Blockhost', click: () => actions.open() },
    { type: 'separator' },
    ...active.map((s): MenuItemConstructorOptions => ({
      label: `${plain(s.name)} (${s.status})`,
      submenu: [
        { label: 'Open', click: () => actions.openServer(s.id) },
        {
          label: 'Stop',
          enabled: s.status !== 'stopping',
          click: () => actions.stopServer(s.id)
        }
      ]
    })),
    ...(active.length > 0 ? [{ type: 'separator' } as const] : []),
    { label: 'Quit', click: () => actions.quit() }
  ]
}

export function trayTooltip(servers: TrayServer[]): string {
  const count = servers.filter(isUp).length
  if (count === 0) return 'Blockhost'
  return `Blockhost, ${count} ${count === 1 ? 'server' : 'servers'} running`
}

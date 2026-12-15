import type { ServerView } from '../../../shared/types'

const NAME_PATTERN = /^[\w .()-]+$/
const RESERVED_DEVICE_NAMES = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i

/** Why a server name can't be used, or null if it's fine. The name is trimmed first. */
export function serverNameError(name: string, servers: Pick<ServerView, 'name'>[]): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Enter a name'
  if (!NAME_PATTERN.test(trimmed)) return 'Use letters, numbers, spaces, dots, dashes or brackets'
  if (/^[. ]+$/.test(trimmed)) return 'This name is not allowed'
  if (/[. ]$/.test(trimmed)) return 'The name cannot end with a dot or space'
  if (RESERVED_DEVICE_NAMES.test(trimmed)) return 'This name is reserved by Windows'
  if (servers.some((s) => s.name.toLowerCase() === trimmed.toLowerCase()))
    return 'Another server already uses this name'
  return null
}

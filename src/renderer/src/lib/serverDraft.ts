import {
  autoRestartEnabled,
  confirmStopEnabled,
  type ServerPatch,
  type ServerView
} from '../../../shared/types'

export const DEFAULT_RESTART_TIME = '04:00'
export const DEFAULT_DISK_LIMIT_GB = '10'

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const MAX_DISK_LIMIT_GB = 10_240

/** Blockhost's own settings for a server, as the Settings page edits them. */
export interface ServerSettings {
  name: string
  autoRestart: boolean
  startOnLaunch: boolean
  confirmStop: boolean
  allowControl: boolean
  /** Time of day, or null when the server doesn't restart daily. */
  dailyRestart: string | null
  ramMb: number
  /** As typed, or null for no limit. */
  diskLimitGb: string | null
  /** Null for the Java that Blockhost manages. */
  javaPath: string | null
  optimizedFlags: boolean
  /** Separated by spaces. */
  jvmArgs: string
}

export function serverSettings(server: ServerView): ServerSettings {
  return {
    name: server.name,
    autoRestart: autoRestartEnabled(server),
    startOnLaunch: server.startOnLaunch === true,
    confirmStop: confirmStopEnabled(server),
    allowControl: server.allowControl === true,
    dailyRestart: server.dailyRestart?.time ?? null,
    ramMb: server.ramMb,
    diskLimitGb: server.diskLimitMb === undefined ? null : String(server.diskLimitMb / 1024),
    javaPath: server.javaPath ?? null,
    optimizedFlags: server.optimizedFlags === true,
    jvmArgs: server.jvmArgs.join(' ')
  }
}

const splitArgs = (text: string): string[] => text.split(/\s+/).filter(Boolean)

/** Only the settings that differ, in the form the server is updated with. */
export function settingsPatch(saved: ServerSettings, next: ServerSettings): ServerPatch {
  const patch: ServerPatch = {}
  if (next.name.trim() !== saved.name) patch.name = next.name.trim()
  if (next.autoRestart !== saved.autoRestart) patch.autoRestart = next.autoRestart
  if (next.startOnLaunch !== saved.startOnLaunch) patch.startOnLaunch = next.startOnLaunch
  if (next.confirmStop !== saved.confirmStop) patch.confirmStop = next.confirmStop
  if (next.allowControl !== saved.allowControl) patch.allowControl = next.allowControl
  if (next.dailyRestart !== saved.dailyRestart) {
    patch.dailyRestart = next.dailyRestart === null ? null : { time: next.dailyRestart }
  }
  if (next.ramMb !== saved.ramMb) patch.ramMb = next.ramMb
  if (next.diskLimitGb !== saved.diskLimitGb) {
    patch.diskLimitMb = next.diskLimitGb === null ? null : Number(next.diskLimitGb) * 1024
  }
  if (next.javaPath !== saved.javaPath) patch.javaPath = next.javaPath
  if (next.optimizedFlags !== saved.optimizedFlags) patch.optimizedFlags = next.optimizedFlags
  const args = splitArgs(next.jvmArgs)
  if (args.join(' ') !== splitArgs(saved.jvmArgs).join(' ')) patch.jvmArgs = args
  return patch
}

/** Why these settings can't be saved yet, or undefined when they can. */
export function settingsProblem(settings: ServerSettings): string | undefined {
  if (!settings.name.trim()) return 'Give the server a name.'
  if (settings.dailyRestart !== null && !TIME_PATTERN.test(settings.dailyRestart)) {
    return 'Enter a time for the daily restart.'
  }
  if (settings.diskLimitGb !== null) {
    const gb = Number(settings.diskLimitGb)
    if (!Number.isInteger(gb) || gb < 1 || gb > MAX_DISK_LIMIT_GB) {
      return `Enter a disk limit from 1 to ${MAX_DISK_LIMIT_GB} GB.`
    }
  }
  return undefined
}

/** True when a running server only picks the change up the next time it starts. */
export function patchNeedsRestart(patch: ServerPatch): boolean {
  return (
    patch.ramMb !== undefined ||
    patch.javaPath !== undefined ||
    patch.jvmArgs !== undefined ||
    patch.optimizedFlags !== undefined
  )
}

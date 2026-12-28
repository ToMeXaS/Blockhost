import { matchesQuery } from './propertyCatalog'

export type ServerGroupId = 'name' | 'listing' | 'restarts' | 'memory' | 'delete'

export const SERVER_GROUPS: { id: ServerGroupId; label: string }[] = [
  { id: 'name', label: 'Name and version' },
  { id: 'listing', label: 'Server listing' },
  { id: 'restarts', label: 'Starting and restarting' },
  { id: 'memory', label: 'Memory and Java' },
  { id: 'delete', label: 'Delete server' }
]

/** Every setting Blockhost keeps itself. `words` are other names people may search for. */
export const SERVER_SETTINGS = [
  { id: 'name', group: 'name', title: 'Server name', words: 'rename' },
  { id: 'version', group: 'name', title: 'Minecraft version', words: 'update upgrade build' },
  { id: 'folder', group: 'name', title: 'Server folder', words: 'files directory path location' },
  { id: 'icon', group: 'listing', title: 'Icon', words: 'picture image logo server-icon.png' },
  { id: 'motd1', group: 'listing', title: 'First line', words: 'motd message of the day' },
  { id: 'motd2', group: 'listing', title: 'Second line', words: 'motd message of the day' },
  { id: 'motdStyle', group: 'listing', title: 'Colors and styles', words: 'motd bold italic' },
  { id: 'autoRestart', group: 'restarts', title: 'Restart after a crash', words: 'automatically' },
  {
    id: 'startOnLaunch',
    group: 'restarts',
    title: 'Start when Blockhost opens',
    words: 'automatically launch'
  },
  { id: 'dailyRestart', group: 'restarts', title: 'Restart every day', words: 'daily schedule' },
  {
    id: 'confirmStop',
    group: 'restarts',
    title: 'Ask before stopping',
    words: 'confirm players online'
  },
  {
    id: 'allowControl',
    group: 'restarts',
    title: 'Let programs control it',
    words: 'command line cli script remote control api'
  },
  { id: 'memory', group: 'memory', title: 'Memory', words: 'ram gb' },
  { id: 'java', group: 'memory', title: 'Java', words: 'temurin jdk runtime' },
  {
    id: 'optimizedFlags',
    group: 'memory',
    title: 'Tuned start options',
    words: "aikar's optimized jvm flags garbage collection performance"
  },
  {
    id: 'jvmArgs',
    group: 'memory',
    title: 'Extra start options',
    words: 'jvm java arguments flags'
  },
  { id: 'diskLimit', group: 'memory', title: 'Limit disk space', words: 'storage size gb' },
  { id: 'delete', group: 'delete', title: 'Delete this server', words: 'remove' }
] as const satisfies readonly { id: string; group: ServerGroupId; title: string; words: string }[]

export type ServerSettingId = (typeof SERVER_SETTINGS)[number]['id']

export function settingTitle(id: ServerSettingId): string {
  return SERVER_SETTINGS.find((s) => s.id === id)!.title
}

/** The settings that match by title, by another name for them, or by the name of their group. */
export function findServerSettings(query: string): Set<ServerSettingId> {
  const groups = new Map(SERVER_GROUPS.map((g) => [g.id, g.label]))
  return new Set(
    SERVER_SETTINGS.filter(
      (s) => matchesQuery(query, s.title, s.words) || matchesQuery(query, groups.get(s.group))
    ).map((s) => s.id)
  )
}

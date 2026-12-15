import { CONTENT_LABELS, type ServerType } from '../../../shared/types'

export type Section =
  | 'overview'
  | 'console'
  | 'content'
  | 'properties'
  | 'appearance'
  | 'backups'
  | 'connect'
  | 'settings'

export interface SectionInfo {
  id: Section
  label: string
}

const ORDER: Section[] = [
  'overview',
  'console',
  'content',
  'properties',
  'appearance',
  'backups',
  'connect',
  'settings'
]

const LABELS: Record<Exclude<Section, 'content'>, string> = {
  overview: 'Dashboard',
  console: 'Console',
  properties: 'Config',
  appearance: 'Appearance',
  backups: 'Backups',
  connect: 'Connect',
  settings: 'Settings'
}

/** The sidebar sections a server of this type has, in order. */
export function sectionsFor(type: ServerType): SectionInfo[] {
  const contentLabel = CONTENT_LABELS[type]
  return ORDER.flatMap((id): SectionInfo[] => {
    if (id !== 'content') return [{ id, label: LABELS[id] }]
    return contentLabel ? [{ id, label: contentLabel }] : []
  })
}

const TAB_SECTIONS = new Set<Section>([
  'overview',
  'console',
  'content',
  'properties',
  'appearance'
])

/** The server's primary views, shown in the tab bar under its title. */
export function tabSectionsFor(type: ServerType): SectionInfo[] {
  return sectionsFor(type).filter((s) => TAB_SECTIONS.has(s.id))
}

/** The server's admin areas, listed in the sidebar's Server group. */
export function sidebarSectionsFor(type: ServerType): SectionInfo[] {
  return sectionsFor(type).filter((s) => !TAB_SECTIONS.has(s.id))
}

/** The remembered section if this server type has it, otherwise Dashboard. */
export function resolveSection(type: ServerType, remembered?: Section): Section {
  if (!remembered) return 'overview'
  return sectionsFor(type).some((s) => s.id === remembered) ? remembered : 'overview'
}

import { createContext, useContext, type ReactNode } from 'react'
import { settingTitle, type ServerSettingId } from '../../../lib/settingsIndex'

interface Search {
  query: string
  /** Blockhost's own settings that match; null while nothing is searched for. */
  shown: ReadonlySet<ServerSettingId> | null
}

export const SettingsSearch = createContext<Search>({ query: '', shown: null })

/** One group of settings, titled like its entry in the list on the left. */
export function GroupPanel({
  title,
  aside,
  children
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="rounded-card bg-panel px-[18px] py-4">
      <div className="mb-3.5 flex items-center justify-between gap-4">
        <h2 className="min-w-0 truncate text-lg font-semibold leading-6">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** A setting: what it is on the left, its control on the right. */
export function Row({
  title,
  keyName,
  helper,
  wide = false,
  children
}: {
  title: ReactNode
  /** Its name in the file, shown on hover and while searching. */
  keyName?: string
  helper?: ReactNode
  /** Gives the control the room instead of the text. */
  wide?: boolean
  children: ReactNode
}) {
  const { query } = useContext(SettingsSearch)
  return (
    <div className="group/row flex items-center justify-between gap-6 border-t border-border py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className={wide ? 'w-44 shrink-0' : 'min-w-0 flex-1'}>
        <div className="flex items-baseline gap-2">
          <span className="font-medium text-text" title={keyName}>
            {title}
          </span>
          {keyName && (
            <span
              className={`min-w-0 flex-1 basis-0 truncate font-mono text-xs text-muted transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100 ${
                query ? '' : 'opacity-0'
              }`}
            >
              {keyName}
            </span>
          )}
        </div>
        {helper && <p className="mt-0.5 text-[13px] text-muted">{helper}</p>}
      </div>
      <div
        className={
          wide ? 'min-w-0 max-w-[460px] flex-1' : 'flex shrink-0 items-center justify-end gap-3'
        }
      >
        {children}
      </div>
    </div>
  )
}

/** A setting Blockhost keeps itself; left out while a search doesn't match it. */
export function SettingRow({
  id,
  ...row
}: {
  id: ServerSettingId
  helper?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  const { shown } = useContext(SettingsSearch)
  if (shown && !shown.has(id)) return null
  return <Row title={settingTitle(id)} {...row} />
}

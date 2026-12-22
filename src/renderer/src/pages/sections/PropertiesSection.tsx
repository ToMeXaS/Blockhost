import { useCallback, useEffect, useState } from 'react'
import type { ConfigFileInfo, ServerView } from '../../../../shared/types'
import { useToast } from '../../components/Toaster'
import { PageTitle, readableClass, tabClass } from '../../components/ui'
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges'
import { api, errorMessage } from '../../lib/api'
import { PropertiesEditor } from './config/PropertiesEditor'
import { YamlConfigEditor } from './config/YamlConfigEditor'

const PROPERTIES = 'server.properties'

export function PropertiesSection({
  server,
  onChanged
}: {
  server: ServerView
  onChanged: () => void
}) {
  const toast = useToast()
  const [files, setFiles] = useState<ConfigFileInfo[]>([])
  const [active, setActive] = useState<string>(PROPERTIES)
  const [opened, setOpened] = useState<Set<string>>(() => new Set([PROPERTIES]))
  const [dirty, setDirty] = useState<Record<string, number>>({})
  useUnsavedChanges(Object.values(dirty).reduce((sum, n) => sum + n, 0))

  useEffect(() => {
    api
      .listConfigFiles(server.id)
      .then(setFiles)
      .catch((err) => toast.error(errorMessage(err)))
    // toast is stable for the provider's lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.id])

  const markDirty = useCallback(
    (key: string, count: number) =>
      setDirty((prev) => (prev[key] === count ? prev : { ...prev, [key]: count })),
    []
  )
  const onPropertiesDirty = useCallback((n: number) => markDirty(PROPERTIES, n), [markDirty])

  function open(key: string) {
    setActive(key)
    setOpened((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
  }

  const chips = [
    { key: PROPERTIES, label: PROPERTIES },
    ...files.map((f) => ({ key: f.id, label: f.label }))
  ]

  return (
    <div className={`${readableClass} space-y-4 pb-6`}>
      <PageTitle title="Config" description="The files that control how the server plays." />
      <div
        role="tablist"
        aria-label="Config files"
        className="flex flex-wrap gap-x-5 border-b border-border text-[13px]"
      >
        {chips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            role="tab"
            aria-selected={chip.key === active}
            onClick={() => open(chip.key)}
            className={tabClass(chip.key === active)}
          >
            {chip.label}
            {(dirty[chip.key] ?? 0) > 0 && (
              <span className="h-1.5 w-1.5 bg-mark" aria-label="unsaved changes" />
            )}
          </button>
        ))}
      </div>

      <div hidden={active !== PROPERTIES}>
        <PropertiesEditor server={server} onChanged={onChanged} onDirtyChange={onPropertiesDirty} />
      </div>
      {files
        .filter((f) => opened.has(f.id))
        .map((f) => (
          <div key={f.id} hidden={active !== f.id}>
            <YamlConfigEditor server={server} file={f} onDirtyChange={(n) => markDirty(f.id, n)} />
          </div>
        ))}
    </div>
  )
}

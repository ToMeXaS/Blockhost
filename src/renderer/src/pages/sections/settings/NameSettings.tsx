import { useState } from 'react'
import { SERVER_TYPE_LABELS, type ServerView } from '../../../../../shared/types'
import { useToast } from '../../../components/Toaster'
import { Button, inputClass } from '../../../components/ui'
import type { ServerDraft } from '../../../hooks/useServerDraft'
import { api, errorMessage } from '../../../lib/api'
import { SettingRow } from './parts'
import { VersionDialog } from './VersionDialog'

/** What the server is called, which Minecraft it runs and where its files are. */
export function NameSettings({
  server,
  draft,
  onChanged
}: {
  server: ServerView
  draft: ServerDraft
  onChanged: () => void
}) {
  const toast = useToast()
  const [changingVersion, setChangingVersion] = useState(false)
  const stopped = server.status === 'stopped' || server.status === 'crashed'
  const version = `${SERVER_TYPE_LABELS[server.type]} ${server.mcVersion}${
    server.build ? `, build ${server.build}` : ''
  }`

  return (
    <div>
      <SettingRow id="name" helper="Only you see this, in Blockhost.">
        <input
          aria-label="Server name"
          className={`${inputClass} !w-56`}
          value={draft.values.name}
          onChange={(e) => draft.set({ name: e.target.value })}
        />
      </SettingRow>
      <SettingRow
        id="version"
        helper={stopped ? version : `${version}. Stop the server to change it.`}
      >
        <Button disabled={!stopped} onClick={() => setChangingVersion(true)}>
          Change version
        </Button>
      </SettingRow>
      <SettingRow
        id="folder"
        helper={<span className="break-all font-mono text-xs">{server.dir}</span>}
      >
        <Button
          onClick={() =>
            void api.openFolder(server.id).catch((err) => toast.error(errorMessage(err)))
          }
        >
          Open folder
        </Button>
      </SettingRow>
      {changingVersion && (
        <VersionDialog
          server={server}
          onChanged={onChanged}
          onClose={() => setChangingVersion(false)}
        />
      )}
    </div>
  )
}

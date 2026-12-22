import { useEffect, useState } from 'react'
import {
  confirmStopEnabled,
  SERVER_TYPE_LABELS,
  type ServerView
} from '../../../../../shared/types'
import { useToast } from '../../../components/Toaster'
import { Button, Card, Switch } from '../../../components/ui'
import { api, errorMessage } from '../../../lib/api'
import { withProperty } from '../../../lib/dashboard'
import { CommitInput, SettingRow, useSavePatch } from './parts'
import { VersionDialog } from './VersionDialog'

const IDLE_KEY = 'player-idle-timeout'
const MAX_PLAYERS_KEY = 'max-players'

/** The whole number in `text` when it is within the range, otherwise null. */
function wholeNumber(text: string, min: number, max: number): number | null {
  const n = Number(text)
  return /^\d+$/.test(text) && n >= min && n <= max ? n : null
}

/** The server's name and how it treats its players. */
export function GeneralSettings({
  server,
  onChanged
}: {
  server: ServerView
  onChanged: () => void
}) {
  const toast = useToast()
  const { saving, save } = useSavePatch(server, onChanged)
  const [confirmStop, setConfirmStop] = useState(confirmStopEnabled(server))
  const [maxPlayers, setMaxPlayers] = useState<string | null>(null)
  const [idle, setIdle] = useState<string | null>(null)
  const [readFailed, setReadFailed] = useState(false)
  const [changingVersion, setChangingVersion] = useState(false)
  const stopped = server.status === 'stopped' || server.status === 'crashed'
  const up = server.status === 'running' || server.status === 'starting'
  const afterRestart = up ? ' Applies after a restart.' : ''

  useEffect(() => {
    let alive = true
    api
      .readProperties(server.id)
      .then((entries) => {
        if (!alive) return
        const read = (key: string) => entries.find((e) => e.key === key)?.value.trim()
        setIdle(read(IDLE_KEY) || '0')
        setMaxPlayers(read(MAX_PLAYERS_KEY) || '20')
      })
      .catch(() => {
        if (alive) setReadFailed(true)
      })
    return () => {
      alive = false
    }
  }, [server.id])

  async function rename(name: string): Promise<boolean> {
    if (!name) return false
    try {
      await api.updateServer(server.id, { name })
      onChanged()
      return true
    } catch (err) {
      toast.error(errorMessage(err))
      return false
    }
  }

  async function saveProperty(key: string, value: string): Promise<boolean> {
    try {
      const entries = await api.readProperties(server.id)
      await api.writeProperties(server.id, withProperty(entries, key, value))
      onChanged()
      return true
    } catch (err) {
      toast.error(errorMessage(err))
      return false
    }
  }

  async function saveMaxPlayers(text: string): Promise<boolean> {
    const n = wholeNumber(text, 1, 10_000)
    if (n === null) {
      toast.error('The player limit must be a whole number from 1 to 10000.')
      return false
    }
    if (!(await saveProperty(MAX_PLAYERS_KEY, String(n)))) return false
    setMaxPlayers(String(n))
    return true
  }

  async function saveIdle(text: string): Promise<boolean> {
    const n = wholeNumber(text, 0, 1440)
    if (n === null) {
      toast.error('Enter a number of minutes from 0 to 1440.')
      return false
    }
    if (!(await saveProperty(IDLE_KEY, String(n)))) return false
    setIdle(String(n))
    return true
  }

  const helper = (text: string) => (readFailed ? "Couldn't read server.properties." : text)

  return (
    <Card title="General">
      <div>
        <SettingRow title="Server name" helper="Shown in Blockhost only.">
          <CommitInput label="Server name" width="w-52" value={server.name} onCommit={rename} />
        </SettingRow>
        <SettingRow
          title="Minecraft version"
          helper={`${SERVER_TYPE_LABELS[server.type]} ${server.mcVersion}${
            server.build ? `, build ${server.build}` : ''
          }${stopped ? '' : '. Stop the server to change it.'}`}
        >
          <Button disabled={!stopped} onClick={() => setChangingVersion(true)}>
            Change
          </Button>
        </SettingRow>
        <SettingRow
          title="Player limit"
          helper={helper(`How many players can be on at once.${afterRestart}`)}
        >
          <CommitInput
            label="Player limit"
            numeric
            width="w-24"
            value={maxPlayers}
            onCommit={saveMaxPlayers}
          />
        </SettingRow>
        <SettingRow title="Kick idle players" helper={helper(`0 turns it off.${afterRestart}`)}>
          <CommitInput
            label="Kick idle players after minutes"
            numeric
            width="w-24"
            value={idle}
            onCommit={saveIdle}
          />
          <span className="text-sm text-text-2">minutes</span>
        </SettingRow>
        <SettingRow
          title="Ask before stopping with players online"
          helper="Asks before Stop or Restart while someone is playing."
        >
          <Switch
            label="Ask before stopping with players online"
            checked={confirmStop}
            disabled={saving.has('confirmStop')}
            onChange={(on) => {
              setConfirmStop(on)
              void save('confirmStop', { confirmStop: on }, () => setConfirmStop(!on))
            }}
          />
        </SettingRow>
      </div>
      {changingVersion && (
        <VersionDialog
          server={server}
          onChanged={onChanged}
          onClose={() => setChangingVersion(false)}
        />
      )}
    </Card>
  )
}

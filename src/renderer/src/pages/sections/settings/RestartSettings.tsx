import { inputClass, Switch } from '../../../components/ui'
import type { ServerDraft } from '../../../hooks/useServerDraft'
import { DEFAULT_RESTART_TIME } from '../../../lib/serverDraft'
import { SettingRow } from './parts'

/** When the server starts and restarts by itself, and what Blockhost asks before it stops. */
export function RestartSettings({ draft }: { draft: ServerDraft }) {
  const { saved, values, set } = draft
  return (
    <div>
      <SettingRow
        id="autoRestart"
        helper="Waits 5 seconds first. Tries up to 3 times in 10 minutes."
      >
        <Switch
          label="Restart after a crash"
          checked={values.autoRestart}
          onChange={(autoRestart) => set({ autoRestart })}
        />
      </SettingRow>
      <SettingRow id="startOnLaunch" helper="Starts this server every time you open Blockhost.">
        <Switch
          label="Start when Blockhost opens"
          checked={values.startOnLaunch}
          onChange={(startOnLaunch) => set({ startOnLaunch })}
        />
      </SettingRow>
      <SettingRow
        id="dailyRestart"
        helper="Players are warned 5 minutes, 1 minute and 10 seconds before. Skipped if the server isn’t running."
      >
        {values.dailyRestart !== null && (
          <input
            type="time"
            aria-label="Daily restart time"
            className={`${inputClass} !w-32`}
            step={60}
            value={values.dailyRestart}
            onChange={(e) => set({ dailyRestart: e.target.value })}
          />
        )}
        <Switch
          label="Restart every day"
          checked={values.dailyRestart !== null}
          onChange={(on) =>
            set({ dailyRestart: on ? (saved.dailyRestart ?? DEFAULT_RESTART_TIME) : null })
          }
        />
      </SettingRow>
      <SettingRow id="confirmStop" helper="Only when someone is playing.">
        <Switch
          label="Ask before stopping"
          checked={values.confirmStop}
          onChange={(confirmStop) => set({ confirmStop })}
        />
      </SettingRow>
      <SettingRow
        id="allowControl"
        helper="Any program running under your Windows account can then start, stop and restart this server and send it commands, using the blockhost command."
      >
        <Switch
          label="Let programs control it"
          checked={values.allowControl}
          onChange={(allowControl) => set({ allowControl })}
        />
      </SettingRow>
    </div>
  )
}

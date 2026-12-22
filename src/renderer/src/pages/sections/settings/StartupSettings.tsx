import { useState } from 'react'
import { autoRestartEnabled, type ServerView } from '../../../../../shared/types'
import { Card, inputClass, Switch } from '../../../components/ui'
import { blurOnEnter, SettingRow, useSavePatch } from './parts'

const DEFAULT_RESTART_TIME = '04:00'
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

/** When the server starts and restarts by itself. */
export function StartupSettings({
  server,
  onChanged
}: {
  server: ServerView
  onChanged: () => void
}) {
  const { saving, save } = useSavePatch(server, onChanged)
  const [autoRestart, setAutoRestart] = useState(autoRestartEnabled(server))
  const [startOnLaunch, setStartOnLaunch] = useState(server.startOnLaunch === true)
  const [dailyOn, setDailyOn] = useState(server.dailyRestart !== undefined)
  const [dailyTime, setDailyTime] = useState(server.dailyRestart?.time ?? DEFAULT_RESTART_TIME)
  const [savedDailyTime, setSavedDailyTime] = useState(server.dailyRestart?.time)

  function saveDailyRestart(on: boolean) {
    const prevTime = dailyTime
    const time = on ? DEFAULT_RESTART_TIME : dailyTime
    setDailyOn(on)
    setDailyTime(time)
    setSavedDailyTime(on ? time : undefined)
    void save('dailyRestart', { dailyRestart: on ? { time } : null }, () => {
      setDailyOn(!on)
      setDailyTime(prevTime)
      setSavedDailyTime(on ? undefined : prevTime)
    })
  }

  function saveDailyTime() {
    if (!TIME_PATTERN.test(dailyTime)) {
      setDailyTime(savedDailyTime ?? DEFAULT_RESTART_TIME)
      return
    }
    if (dailyTime === savedDailyTime) return
    const prev = savedDailyTime
    setSavedDailyTime(dailyTime)
    void save('dailyRestart', { dailyRestart: { time: dailyTime } }, () => {
      setSavedDailyTime(prev)
      setDailyTime(prev ?? DEFAULT_RESTART_TIME)
    })
  }

  return (
    <Card title="Startup & restarts">
      <div>
        <SettingRow
          title="Restart automatically if it crashes"
          helper="Waits 5 seconds, up to 3 times in 10 minutes."
        >
          <Switch
            label="Restart automatically if it crashes"
            checked={autoRestart}
            disabled={saving.has('autoRestart')}
            onChange={(on) => {
              setAutoRestart(on)
              void save('autoRestart', { autoRestart: on }, () => setAutoRestart(!on))
            }}
          />
        </SettingRow>
        <SettingRow
          title="Start when Blockhost opens"
          helper="Starts this server every time you open Blockhost."
        >
          <Switch
            label="Start when Blockhost opens"
            checked={startOnLaunch}
            disabled={saving.has('startOnLaunch')}
            onChange={(on) => {
              setStartOnLaunch(on)
              void save('startOnLaunch', { startOnLaunch: on }, () => setStartOnLaunch(!on))
            }}
          />
        </SettingRow>
        <SettingRow
          title="Restart every day"
          helper="Players get a warning 5 minutes, 1 minute and 10 seconds before. Skipped if the server isn't running."
        >
          {dailyOn && (
            <div className="w-32">
              <input
                type="time"
                aria-label="Daily restart time"
                className={`${inputClass} font-mono`}
                step={60}
                value={dailyTime}
                onChange={(e) => setDailyTime(e.target.value)}
                onBlur={saveDailyTime}
                onKeyDown={blurOnEnter}
              />
            </div>
          )}
          <Switch
            label="Restart every day"
            checked={dailyOn}
            disabled={saving.has('dailyRestart')}
            onChange={saveDailyRestart}
          />
        </SettingRow>
      </div>
    </Card>
  )
}

import { useEffect, useState } from 'react'
import type { SystemInfo } from '../../../../../shared/types'
import { useToast } from '../../../components/Toaster'
import { Button, inputClass, Switch } from '../../../components/ui'
import type { ServerDraft } from '../../../hooks/useServerDraft'
import { api, errorMessage } from '../../../lib/api'
import { formatRam, maxRamMb } from '../../../lib/format'
import { DEFAULT_DISK_LIMIT_GB } from '../../../lib/serverDraft'
import { SettingRow } from './parts'

/** What the server may use of this PC, and how it is launched. */
export function MemorySettings({ draft }: { draft: ServerDraft }) {
  const toast = useToast()
  const { saved, values, set } = draft
  const [sys, setSys] = useState<SystemInfo | null>(null)
  useEffect(() => {
    api
      .systemInfo()
      .then(setSys)
      .catch(() => {})
  }, [])
  const ramMax = Math.max(sys ? maxRamMb(sys.totalRamMb) : 16384, saved.ramMb)

  function browseJava() {
    api
      .pickJava()
      .then((picked) => picked && set({ javaPath: picked }))
      .catch((err) => toast.error(errorMessage(err)))
  }

  return (
    <div>
      <SettingRow
        id="memory"
        helper={`2 GB suits a few players without mods.${
          sys ? ` This PC has ${Math.round(sys.totalRamMb / 1024)} GB.` : ''
        }`}
      >
        <input
          type="range"
          aria-label="Memory"
          aria-valuetext={formatRam(values.ramMb)}
          className="w-48 accent-accent"
          min={1024}
          max={ramMax}
          step={512}
          value={values.ramMb}
          onChange={(e) => set({ ramMb: Number(e.target.value) })}
        />
        <span className="w-14 text-right font-medium">{formatRam(values.ramMb)}</span>
      </SettingRow>
      <SettingRow
        id="java"
        helper={
          values.javaPath === null ? (
            'Blockhost downloads the right version for you.'
          ) : (
            <span className="break-all font-mono text-xs">{values.javaPath}</span>
          )
        }
      >
        {values.javaPath !== null && (
          <Button onClick={() => set({ javaPath: null })}>Use the automatic one</Button>
        )}
        <Button onClick={browseJava}>
          {values.javaPath === null ? 'Use my own Java' : 'Choose another'}
        </Button>
      </SettingRow>
      <SettingRow
        id="optimizedFlags"
        helper="Aikar’s flags for Java. Fewer pauses on busy servers."
      >
        <Switch
          label="Tuned start options"
          checked={values.optimizedFlags}
          onChange={(optimizedFlags) => set({ optimizedFlags })}
        />
      </SettingRow>
      <SettingRow
        id="diskLimit"
        helper="Warns you when the server’s folder gets close. Once it’s over, the server won’t start."
      >
        {values.diskLimitGb !== null && (
          <span className="flex items-center gap-2 text-text-2">
            <input
              aria-label="Disk limit in GB"
              inputMode="numeric"
              className={`${inputClass} !w-20`}
              value={values.diskLimitGb}
              onChange={(e) => set({ diskLimitGb: e.target.value.trim() })}
            />
            GB
          </span>
        )}
        <Switch
          label="Limit disk space"
          checked={values.diskLimitGb !== null}
          onChange={(on) =>
            set({ diskLimitGb: on ? (saved.diskLimitGb ?? DEFAULT_DISK_LIMIT_GB) : null })
          }
        />
      </SettingRow>
      <SettingRow
        id="jvmArgs"
        wide
        helper="For Java, with spaces between them. These win over the tuned ones."
      >
        <input
          aria-label="Extra start options"
          className={`${inputClass} font-mono !text-[13px]`}
          spellCheck={false}
          value={values.jvmArgs}
          placeholder="-XX:+UseG1GC"
          onChange={(e) => set({ jvmArgs: e.target.value })}
        />
      </SettingRow>
    </div>
  )
}

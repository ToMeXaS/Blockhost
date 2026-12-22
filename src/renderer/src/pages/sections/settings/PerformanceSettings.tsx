import { useEffect, useState } from 'react'
import type { ServerView, SystemInfo } from '../../../../../shared/types'
import { useToast } from '../../../components/Toaster'
import { Button, Card, Field, inputClass, Switch } from '../../../components/ui'
import { useUnsavedChanges } from '../../../hooks/useUnsavedChanges'
import { api, errorMessage } from '../../../lib/api'
import { formatRam, maxRamMb } from '../../../lib/format'
import { useSavePatch } from './parts'

/** Memory, disk and Java: what the server may use and how it is launched. */
export function PerformanceSettings({
  server,
  onChanged
}: {
  server: ServerView
  onChanged: () => void
}) {
  const toast = useToast()
  const { saving: savingKeys, save: savePatch } = useSavePatch(server, onChanged)
  const savedLimitGb = String((server.diskLimitMb ?? 10_240) / 1024)
  const [sys, setSys] = useState<SystemInfo | null>(null)
  const [ramMb, setRamMb] = useState(server.ramMb)
  const [limitOn, setLimitOn] = useState(server.diskLimitMb !== undefined)
  const [limitGb, setLimitGb] = useState(savedLimitGb)
  const [jvmArgs, setJvmArgs] = useState(server.jvmArgs.join(' '))
  const [javaPath, setJavaPath] = useState<string | undefined>(server.javaPath)
  const [optimizedFlags, setOptimizedFlags] = useState(server.optimizedFlags === true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api
      .systemInfo()
      .then(setSys)
      .catch(() => {})
  }, [])

  const limitValue = Number(limitGb)
  const limitValid = Number.isInteger(limitValue) && limitValue >= 1 && limitValue <= 10_240
  const diskLimitMb = limitOn ? limitValue * 1024 : undefined
  const dirty =
    ramMb !== server.ramMb ||
    diskLimitMb !== server.diskLimitMb ||
    jvmArgs.split(/\s+/).filter(Boolean).join(' ') !== server.jvmArgs.join(' ') ||
    javaPath !== server.javaPath
  useUnsavedChanges(dirty ? 1 : 0)
  const stopped = server.status === 'stopped' || server.status === 'crashed'
  const ramMax = Math.max(sys ? maxRamMb(sys.totalRamMb) : 16384, server.ramMb)

  function discard() {
    setRamMb(server.ramMb)
    setLimitOn(server.diskLimitMb !== undefined)
    setLimitGb(savedLimitGb)
    setJvmArgs(server.jvmArgs.join(' '))
    setJavaPath(server.javaPath)
  }

  async function save() {
    setSaving(true)
    try {
      const result = await api.updateServer(server.id, {
        ramMb,
        diskLimitMb: diskLimitMb ?? null,
        jvmArgs: jvmArgs.split(/\s+/).filter(Boolean),
        javaPath: javaPath ?? null
      })
      toast.success(stopped ? 'Saved.' : 'Saved. Changes apply the next time the server starts.')
      if (result.warning) toast.warn(result.warning)
      onChanged()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  async function browseJava() {
    const picked = await api.pickJava()
    if (picked) setJavaPath(picked)
  }

  return (
    <Card title="Performance" description="Changes apply the next time the server starts.">
      <div className="space-y-4">
        <Field label={`Memory: ${formatRam(ramMb)}`}>
          <input
            type="range"
            className="accent-accent w-full"
            min={1024}
            max={ramMax}
            step={512}
            value={ramMb}
            onChange={(e) => setRamMb(Number(e.target.value))}
          />
        </Field>

        <Field
          label="Disk limit"
          hint={
            limitOn && !limitValid
              ? 'Enter a whole number of GB between 1 and 10240.'
              : 'Warns when the server folder gets close, and stops it from starting once it is over.'
          }
        >
          <div className="flex items-center gap-3">
            <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-sm text-text-2">
              <input
                type="checkbox"
                className="accent-accent"
                checked={limitOn}
                onChange={(e) => setLimitOn(e.target.checked)}
              />
              Limit disk usage
            </label>
            <div className="w-28">
              <input
                type="number"
                aria-label="Disk limit in GB"
                className={`${inputClass} font-mono disabled:opacity-50`}
                min={1}
                max={10_240}
                step={1}
                disabled={!limitOn}
                value={limitGb}
                onChange={(e) => setLimitGb(e.target.value)}
              />
            </div>
            <span className="text-sm text-text-2">GB</span>
          </div>
        </Field>

        <Field
          label="Java"
          hint={
            javaPath
              ? 'Using a custom Java. Make sure its version matches what this Minecraft version needs.'
              : 'Blockhost downloads and uses the right Java version automatically.'
          }
        >
          <div className="flex gap-2">
            <input
              className={`${inputClass} font-mono`}
              readOnly
              value={javaPath ?? 'Automatic (Eclipse Temurin)'}
            />
            <Button onClick={() => void browseJava()}>Browse…</Button>
            {javaPath && <Button onClick={() => setJavaPath(undefined)}>Use automatic</Button>}
          </div>
        </Field>

        <div className="flex items-center justify-between gap-6">
          <div className="min-w-0">
            <p className="text-sm font-medium text-text">Optimized JVM flags</p>
            <p className="mt-0.5 text-[13px] text-muted">
              Uses Aikar's recommended garbage-collection flags. Your extra arguments below still
              apply and take priority.
            </p>
          </div>
          <Switch
            label="Optimized JVM flags"
            checked={optimizedFlags}
            disabled={savingKeys.has('optimizedFlags')}
            onChange={(on) => {
              setOptimizedFlags(on)
              void savePatch('optimizedFlags', { optimizedFlags: on }, () => setOptimizedFlags(!on))
            }}
          />
        </div>

        <Field label="Extra JVM arguments" hint="Advanced. Separate with spaces, e.g. -XX:+UseG1GC">
          <input
            className={`${inputClass} font-mono`}
            value={jvmArgs}
            onChange={(e) => setJvmArgs(e.target.value)}
            placeholder="-XX:+UseG1GC"
          />
        </Field>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={!dirty || saving} onClick={discard}>
            Discard
          </Button>
          <Button
            variant="primary"
            disabled={!dirty || saving || (limitOn && !limitValid)}
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </div>
    </Card>
  )
}

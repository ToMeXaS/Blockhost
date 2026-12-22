import { useEffect, useState } from 'react'
import {
  CONTENT_LABELS,
  SERVER_TYPE_LABELS,
  type ContentFit,
  type ContentFitness,
  type ServerView,
  type UpgradeOptions,
  type UpgradeProgress,
  type UpgradeResult
} from '../../../../../shared/types'
import { Dialog } from '../../../components/ConfirmDialog'
import { useToast } from '../../../components/Toaster'
import { Button, ErrorText, Field, Notice, Select, Switch } from '../../../components/ui'
import { api, errorMessage } from '../../../lib/api'
import { overallPercent, sortFits, versionChoices } from '../../../lib/versionChange'

const FIT_TEXT: Record<ContentFitness, { text: (v: string) => string; className: string }> = {
  ready: { text: () => 'Works as it is', className: 'text-muted' },
  update: { text: () => 'Has an update', className: 'text-muted' },
  beta: { text: () => 'Only a beta so far', className: 'text-warn' },
  none: { text: (v) => `Nothing for ${v} yet`, className: 'text-warn' },
  unknown: { text: () => "Couldn't check", className: 'text-warn' }
}

function SwitchRow({
  label,
  checked,
  onChange
}: {
  label: string
  checked: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm text-text">{label}</span>
      <Switch label={label} checked={checked} onChange={onChange} />
    </div>
  )
}

/** Picks a newer version, shows how the installed plugins or mods cope, then makes the change. */
export function VersionDialog({
  server,
  onChanged,
  onClose
}: {
  server: ServerView
  onChanged: () => void
  onClose: () => void
}) {
  const toast = useToast()
  const noun = (CONTENT_LABELS[server.type] ?? 'Plugins').toLowerCase()
  const [options, setOptions] = useState<UpgradeOptions | null>(null)
  const [showUnstable, setShowUnstable] = useState(false)
  const [version, setVersion] = useState('')
  const [fits, setFits] = useState<ContentFit[] | null>(null)
  const [fitsError, setFitsError] = useState(false)
  const [updatePlugins, setUpdatePlugins] = useState(true)
  const [turnOff, setTurnOff] = useState(false)
  const [progress, setProgress] = useState<UpgradeProgress | null>(null)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<UpgradeResult | null>(null)
  // Kept from when the dialog opened: the server's own version changes once it is done.
  const [from] = useState(server.mcVersion)
  const { id } = server
  const label = SERVER_TYPE_LABELS[server.type]
  const sameVersion = version === from

  useEffect(() => {
    let alive = true
    api
      .upgradeOptions(id)
      .then((next) => {
        if (!alive) return
        setOptions(next)
        setVersion(versionChoices(next, from, false)[0]?.value ?? '')
      })
      .catch((err) => alive && setError(errorMessage(err)))
    return () => {
      alive = false
    }
  }, [id, from])

  useEffect(() => {
    setFits(null)
    setFitsError(false)
    if (!version || sameVersion) return
    let alive = true
    api
      .contentFits(id, version)
      .then((list) => alive && setFits(sortFits(list)))
      .catch(() => alive && setFitsError(true))
    return () => {
      alive = false
    }
  }, [id, version, sameVersion])

  useEffect(() => {
    const offs = [
      api.on('upgrade:progress', (e) => e.serverId === id && setProgress(e)),
      api.on('backup:progress', (e) => {
        if (e.serverId !== id) return
        setProgress((p) => (p?.step === 'backup' ? { ...p, percent: e.percent } : p))
      })
    ]
    return () => offs.forEach((off) => off())
  }, [id])

  const choices = options ? versionChoices(options, from, showUnstable) : []
  const unsupported = (fits ?? []).filter((f) => f.fit === 'none')

  async function change() {
    setRunning(true)
    setError(null)
    setProgress(null)
    try {
      const done = await api.upgradeServer(id, {
        mcVersion: version,
        updatePlugins: updatePlugins && !sameVersion && (fits === null || fits.length > 0),
        disable: turnOff ? unsupported.map((f) => f.fileName) : []
      })
      onChanged()
      if (done.plugins.failed.length > 0) setResult(done)
      else {
        toast.success(`${server.name} is now on ${label} ${version}.`)
        onClose()
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setRunning(false)
    }
  }

  function toggleUnstable(on: boolean) {
    setShowUnstable(on)
    if (!options) return
    const next = versionChoices(options, from, on)
    if (!next.some((c) => c.value === version)) setVersion(next[0]?.value ?? '')
  }

  if (result) {
    return (
      <Dialog title={`${server.name} is now on ${label} ${version}`} width={480} onCancel={onClose}>
        <div className="mt-3 space-y-3 text-sm text-text-2">
          <p>These couldn&apos;t be updated. Check them on the {noun} page before you start.</p>
          <ul className="max-h-52 space-y-2 overflow-y-auto">
            {result.plugins.failed.map((f) => (
              <li key={f.title}>
                <span className="font-medium text-text">{f.title}</span>
                <span className="block text-[13px] text-muted">{f.message}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="mt-5 flex justify-end">
          <Button autoFocus variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </Dialog>
    )
  }

  if (running) {
    const percent = progress ? overallPercent(progress.step, progress.percent) : 0
    return (
      <Dialog title={`Changing ${server.name} to ${label} ${version}`} width={480} onCancel={null}>
        <div className="mt-4 space-y-2" aria-live="polite">
          <div
            role="progressbar"
            aria-label="Version change"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1.5 overflow-hidden rounded-full bg-border"
          >
            <span
              className="block h-full rounded-full bg-mark transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="text-sm text-text-2">{progress?.message ?? 'Getting ready'}</p>
        </div>
      </Dialog>
    )
  }

  return (
    <Dialog title="Change Minecraft version" width={480} onCancel={onClose}>
      <div className="mt-3 space-y-4">
        {error && <ErrorText>{error}</ErrorText>}
        {!options && !error && <p className="text-sm text-muted">Looking for newer versions…</p>}
        {options && (
          <>
            {choices.length === 0 ? (
              <p className="text-sm text-text-2">
                {label} {from} is the newest version available.
              </p>
            ) : (
              <Field label={`From ${label} ${from} to`}>
                <Select
                  aria-label="New version"
                  className="w-full"
                  value={version}
                  options={choices}
                  onChange={setVersion}
                />
              </Field>
            )}
            {options.versions.some((v) => !v.stable) && (
              <SwitchRow
                label="Show snapshots and pre-releases"
                checked={showUnstable}
                onChange={toggleUnstable}
              />
            )}
          </>
        )}
        {version && !sameVersion && server.type !== 'vanilla' && (
          <div className="space-y-3 border-t border-border-soft pt-3">
            {fitsError ? (
              <p className="text-sm text-warn">Couldn&apos;t check your {noun}.</p>
            ) : !fits ? (
              <p className="text-sm text-muted">Checking your {noun}…</p>
            ) : fits.length === 0 ? (
              <p className="text-sm text-muted">No {noun} to check.</p>
            ) : (
              <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-2 text-sm">
                {fits.map((f) => (
                  <li key={f.fileName} className="flex justify-between gap-4">
                    <span className="min-w-0 truncate text-text">{f.title}</span>
                    <span className={`shrink-0 ${FIT_TEXT[f.fit].className}`}>
                      {FIT_TEXT[f.fit].text(version)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {(fitsError || (fits && fits.length > 0)) && (
              <SwitchRow
                label={`Update ${noun} too`}
                checked={updatePlugins}
                onChange={setUpdatePlugins}
              />
            )}
            {unsupported.length > 0 && (
              <SwitchRow
                label={`Turn off ${noun} with nothing for ${version}`}
                checked={turnOff}
                onChange={setTurnOff}
              />
            )}
          </div>
        )}
        {version && (
          <Notice tone="info">
            Blockhost makes a full backup first. To go back, restore that backup; anything played
            after the change is lost.
          </Notice>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button autoFocus onClick={onClose}>
          {version || !options ? 'Cancel' : 'Close'}
        </Button>
        {version && (
          <Button
            variant="primary"
            disabled={!sameVersion && !fits && !fitsError}
            onClick={() => void change()}
          >
            {sameVersion ? 'Update build' : `Change to ${version}`}
          </Button>
        )}
      </div>
    </Dialog>
  )
}

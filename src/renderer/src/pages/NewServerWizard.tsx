import { useEffect, useMemo, useRef, useState } from 'react'
import {
  SERVER_TYPES,
  SERVER_TYPE_LABELS,
  TYPES_WITH_BUILDS,
  type ImportInspection,
  type ServerType,
  type ServerView,
  type SystemInfo,
  type VersionInfo
} from '../../../shared/types'
import { EulaCheckbox } from '../components/EulaCheckbox'
import { ImportFolderPicker } from '../components/ImportFolderPicker'
import { InstallPanel } from '../components/InstallPanel'
import { RamField } from '../components/RamField'
import { Button, Card, ErrorText, Field, inputClass, Segmented, Select } from '../components/ui'
import { useToast } from '../components/Toaster'
import { api, errorMessage } from '../lib/api'
import { defaultRamMb, TYPE_BLURB } from '../lib/format'
import { serverNameError } from '../lib/serverName'

interface Props {
  servers: ServerView[]
  onCancel: () => void
  onCreated: () => void
  onOpen: (id: string) => void
}

const STEP_TITLES = ['Type & version', 'Settings', 'Install']

type Source = 'new' | 'existing'

/** Same characters the main process accepts for a version. */
const VERSION_PATTERN = /^[\w.+-]+$/

function firstFreePort(servers: ServerView[]): number {
  const used = new Set(servers.map((s) => s.port))
  let port = 25565
  while (used.has(port)) port++
  return port
}

export function NewServerWizard({ servers, onCancel, onCreated, onOpen }: Props) {
  const toast = useToast()
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [source, setSource] = useState<Source>('new')
  const [inspection, setInspection] = useState<ImportInspection | null>(null)
  const [picking, setPicking] = useState(false)
  const [pickError, setPickError] = useState<string | null>(null)
  const [sys, setSys] = useState<SystemInfo | null>(null)
  // Only null while importing a folder whose type couldn't be detected.
  const [type, setType] = useState<ServerType | null>('paper')
  const [versions, setVersions] = useState<VersionInfo[]>([])
  const [versionsLoading, setVersionsLoading] = useState(false)
  const [versionsFailed, setVersionsFailed] = useState(false)
  const [showSnapshots, setShowSnapshots] = useState(false)
  const [version, setVersion] = useState('')
  const [builds, setBuilds] = useState<VersionInfo[]>([])
  const [build, setBuild] = useState('')
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  /** The new-server name, kept while the user looks at importing a folder instead. */
  const newModeName = useRef<{ name: string; touched: boolean } | null>(null)
  const [parentDir, setParentDir] = useState('')
  const [ramMb, setRamMb] = useState(2048)
  const [port, setPort] = useState(() => firstFreePort(servers))
  const [portFree, setPortFree] = useState<boolean | null>(null)
  const [eula, setEula] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createdId, setCreatedId] = useState<string | null>(null)

  useEffect(() => {
    api
      .systemInfo()
      .then((info) => {
        setSys(info)
        setParentDir(info.defaultServersDir)
        setRamMb(defaultRamMb(info.totalRamMb))
      })
      .catch((err) => setError(errorMessage(err)))
  }, [])

  useEffect(() => {
    const importing = source === 'existing'
    setVersions([])
    setVersionsFailed(false)
    // An imported server keeps the version found in its folder; otherwise the user picks one.
    setVersion(importing ? (inspection?.mcVersion ?? '') : '')
    setError(null)
    setVersionsLoading(!!type)
    if (!type) return
    let cancelled = false
    api
      .listVersions(type)
      .then((list) => {
        if (cancelled) return
        setVersions(list)
        if (!importing) setVersion(list.find((v) => v.stable)?.id ?? list[0]?.id ?? '')
      })
      .catch((err) => {
        if (cancelled) return
        // When importing, the list is only a convenience; the version can be typed instead.
        if (importing) setVersionsFailed(true)
        else setError(errorMessage(err))
      })
      .finally(() => {
        if (!cancelled) setVersionsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [type, source, inspection])

  useEffect(() => {
    setBuilds([])
    setBuild('')
    if (source === 'existing' || !type || !version || !TYPES_WITH_BUILDS.includes(type)) return
    let cancelled = false
    api
      .listBuilds(type, version)
      .then((list) => {
        if (!cancelled) setBuilds(list)
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [type, version, source])

  useEffect(() => {
    if (!nameTouched && type && version) setName(`${SERVER_TYPE_LABELS[type]} ${version}`)
  }, [type, version, nameTouched])

  useEffect(() => {
    setPortFree(null)
    if (!Number.isInteger(port) || port < 1 || port > 65535) return
    const timer = setTimeout(() => {
      api
        .checkPort(port)
        .then(setPortFree)
        .catch(() => setPortFree(null))
    }, 300)
    return () => clearTimeout(timer)
  }, [port])

  const visibleVersions = useMemo(() => {
    const list = versions.filter((v) => showSnapshots || v.stable)
    // Keep the version found in an imported folder selectable even if the list hides or lacks it.
    const detected = source === 'existing' ? inspection?.mcVersion : null
    return detected && !list.some((v) => v.id === detected)
      ? [{ id: detected, stable: true }, ...list]
      : list
  }, [versions, showSnapshots, source, inspection])
  const trimmedName = name.trim()
  const dir = `${parentDir.replace(/[\\/]+$/, '')}\\${trimmedName}`
  const nameError = serverNameError(name, servers)
  const portValid = Number.isInteger(port) && port >= 1 && port <= 65535
  const portConflict = servers.find((s) => s.port === port)
  const portHint = !portValid
    ? 'Enter a port between 1 and 65535.'
    : portConflict
      ? `Also used by "${portConflict.name}". Both can't run at the same time.`
      : portFree === false
        ? 'This port is in use by another program right now.'
        : portFree
          ? 'Port is free. 25565 is the Minecraft default.'
          : 'Checking…'
  const canCreate = !nameError && portValid && eula && !!parentDir && !!version && !creating

  const importMode = source === 'existing'
  const importable = inspection !== null && inspection.launch !== null
  const trimmedVersion = version.trim()
  const versionError =
    importMode &&
    trimmedVersion &&
    (!VERSION_PATTERN.test(trimmedVersion) || !/^\d+(?:\.\d+)*/.test(trimmedVersion))
      ? 'Enter a Minecraft version like 1.21.4.'
      : null
  // Offline, the version list can't load; let the user type the version instead.
  const typeVersion = importMode && versionsFailed
  const canNext = importMode ? importable && !!type && !!trimmedVersion && !versionError : !!version
  const canImport =
    importable &&
    !!type &&
    !nameError &&
    !!trimmedVersion &&
    !versionError &&
    (inspection.eulaAccepted || eula) &&
    !creating
  const stepTitles = importMode ? STEP_TITLES.slice(0, 2) : STEP_TITLES

  function chooseSource(next: Source) {
    if (next === source) return
    setSource(next)
    setInspection(null)
    setPickError(null)
    setEula(false)
    if (next === 'existing') {
      newModeName.current = { name, touched: nameTouched }
    } else {
      // Put back the name from before importing (never the imported folder's name). An
      // untouched name keeps following the type and version.
      const saved = newModeName.current
      if (saved?.touched || nameTouched) setName(saved?.name ?? '')
      setNameTouched(saved?.touched ?? false)
      setType((t) => t ?? 'paper')
    }
  }

  async function pickImportFolder() {
    setPicking(true)
    setPickError(null)
    try {
      const result = await api.pickImportDir()
      if (!result) return
      setInspection(result)
      setType(result.type)
      setName(result.name)
      setNameTouched(true)
      setEula(false)
    } catch (err) {
      setPickError(errorMessage(err))
    } finally {
      setPicking(false)
    }
  }

  async function pickFolder() {
    const picked = await api.pickFolder()
    if (picked) setParentDir(picked)
  }

  async function create() {
    if (!type) return
    setCreating(true)
    try {
      const server = await api.createServer({
        name: trimmedName,
        type,
        mcVersion: version,
        build: build || undefined,
        dir,
        ramMb,
        port,
        eulaAccepted: eula
      })
      setCreatedId(server.id)
      setStep(3)
      onCreated()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setCreating(false)
    }
  }

  async function runImport() {
    if (!inspection || !type) return
    setCreating(true)
    try {
      const server = await api.importServer({
        dir: inspection.dir,
        name: trimmedName,
        type,
        mcVersion: trimmedVersion,
        ramMb,
        eulaAccepted: eula || inspection.eulaAccepted
      })
      onCreated()
      onOpen(server.id)
    } catch (err) {
      toast.error(errorMessage(err))
      setCreating(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 px-8 py-7">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-[26px] font-bold tracking-tight">New server</h1>
        {step === 1 && servers.length > 0 && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>

      <ol className="flex items-center gap-2 text-[13px]">
        {stepTitles.map((title, i) => {
          const n = i + 1
          const circleClass =
            n === step
              ? 'bg-accent text-accent-ink'
              : n < step
                ? 'bg-ok-bg text-ok-text'
                : 'bg-panel-2 text-faint'
          const labelClass = n <= step ? 'text-text' : 'text-faint'
          return (
            <li key={title} className="flex items-center gap-2">
              {i > 0 && <span className="h-px w-8 bg-border-strong" />}
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs ${circleClass}`}
              >
                {n}
              </span>
              <span className={labelClass}>{title}</span>
            </li>
          )
        })}
      </ol>

      {error && <ErrorText>{error}</ErrorText>}

      {step === 1 && (
        <Card>
          <div className="space-y-5">
            <Segmented
              label="Source"
              options={[
                { value: 'new', label: 'New server' },
                { value: 'existing', label: 'Existing folder' }
              ]}
              value={source}
              onChange={chooseSource}
            />

            {importMode && (
              <ImportFolderPicker
                inspection={inspection}
                picking={picking}
                error={pickError}
                onPick={() => void pickImportFolder()}
              />
            )}

            {(!importMode || importable) && (
              <>
                <Field
                  label="Server type"
                  hint={
                    importMode && !type
                      ? "We couldn't tell what type this server is. Pick one."
                      : undefined
                  }
                >
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {SERVER_TYPES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={t === type}
                        onClick={() => setType(t)}
                        className={`rounded-btn border p-3 text-left ${
                          t === type
                            ? 'border-accent bg-ok-bg/40'
                            : 'border-border-strong bg-sidebar hover:border-muted'
                        }`}
                      >
                        <div className="text-sm font-semibold text-text">
                          {SERVER_TYPE_LABELS[t]}
                        </div>
                        <div className="mt-1 text-xs text-muted">{TYPE_BLURB[t]}</div>
                      </button>
                    ))}
                  </div>
                </Field>

                <Field
                  label="Minecraft version"
                  hint={
                    versionError ??
                    (importMode && inspection?.mcVersion && version === inspection.mcVersion
                      ? 'Found in the server folder.'
                      : undefined)
                  }
                >
                  {typeVersion ? (
                    <input
                      className={`${inputClass} font-mono`}
                      value={version}
                      maxLength={64}
                      placeholder="1.21.4"
                      onChange={(e) => setVersion(e.target.value)}
                    />
                  ) : (
                    <Select
                      className="w-full"
                      aria-label="Minecraft version"
                      value={version}
                      disabled={versionsLoading || !type}
                      onChange={setVersion}
                      options={[
                        ...(versionsLoading
                          ? [{ value: '', label: 'Loading…' }]
                          : !version
                            ? [
                                {
                                  value: '',
                                  label: type ? 'Choose a version…' : 'Pick a server type first',
                                  disabled: true
                                }
                              ]
                            : []),
                        ...visibleVersions.map((v) => ({
                          value: v.id,
                          label: v.stable ? v.id : `${v.id} (snapshot / beta)`
                        }))
                      ]}
                    />
                  )}
                </Field>
                {!typeVersion && (
                  <label className="flex items-center gap-2 text-sm text-muted">
                    <input
                      type="checkbox"
                      className="accent-accent"
                      checked={showSnapshots}
                      onChange={(e) => setShowSnapshots(e.target.checked)}
                    />
                    Show snapshots and pre-releases
                  </label>
                )}

                {!importMode && type && TYPES_WITH_BUILDS.includes(type) && (
                  <Field label="Build">
                    <Select
                      className="w-full"
                      aria-label="Build"
                      value={build}
                      onChange={setBuild}
                      options={[
                        { value: '', label: 'Latest stable (recommended)' },
                        ...builds.map((b) => ({
                          value: b.id,
                          label: `#${b.id}${b.stable ? '' : ' (experimental)'}`
                        }))
                      ]}
                    />
                  </Field>
                )}
              </>
            )}

            <div className="flex justify-end">
              <Button variant="primary" disabled={!canNext} onClick={() => setStep(2)}>
                Next
              </Button>
            </div>
          </div>
        </Card>
      )}

      {step === 2 && (
        <Card>
          <div className="space-y-5">
            <Field label="Server name" hint={nameError ?? undefined}>
              <input
                className={inputClass}
                value={name}
                maxLength={48}
                onChange={(e) => {
                  setName(e.target.value)
                  setNameTouched(true)
                }}
              />
            </Field>

            {importMode && inspection ? (
              <Field
                label="Folder"
                hint="Blockhost runs the server from here. Nothing is copied or moved."
              >
                <input className={`${inputClass} font-mono`} value={inspection.dir} readOnly />
              </Field>
            ) : (
              <Field label="Folder" hint={`Files will be stored in ${dir}`}>
                <div className="flex gap-2">
                  <input className={inputClass} value={parentDir} readOnly />
                  <Button onClick={() => void pickFolder()}>Change…</Button>
                </div>
              </Field>
            )}

            <RamField ramMb={ramMb} totalRamMb={sys?.totalRamMb} onChange={setRamMb} />

            {importMode && inspection ? (
              <Field
                label="Port"
                hint="From server.properties. You can change it later under Config."
              >
                <input className={`${inputClass} font-mono`} value={inspection.port} readOnly />
              </Field>
            ) : (
              <Field label="Port" hint={portHint}>
                <input
                  type="number"
                  className={`${inputClass} font-mono`}
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value))}
                />
              </Field>
            )}

            {!(importMode && inspection?.eulaAccepted) && (
              <EulaCheckbox checked={eula} onChange={setEula} />
            )}

            <div className="flex justify-between">
              <Button disabled={creating} onClick={() => setStep(1)}>
                Back
              </Button>
              {importMode ? (
                <Button variant="primary" disabled={!canImport} onClick={() => void runImport()}>
                  {creating ? 'Importing…' : 'Import server'}
                </Button>
              ) : (
                <Button variant="primary" disabled={!canCreate} onClick={() => void create()}>
                  {creating ? 'Creating…' : 'Create server'}
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      {step === 3 && createdId && (
        <InstallPanel
          serverId={createdId}
          initialState="installing"
          actions={(state) =>
            state === 'done' ? (
              <Button variant="primary" onClick={() => onOpen(createdId)}>
                Open server
              </Button>
            ) : state === 'error' ? (
              <>
                <Button
                  variant="primary"
                  onClick={() =>
                    void api.retryInstall(createdId).catch((err) => toast.error(errorMessage(err)))
                  }
                >
                  Retry
                </Button>
                <Button
                  variant="danger"
                  onClick={() =>
                    void api
                      .removeServer(createdId, false)
                      .then(() => {
                        onCreated()
                        onCancel()
                      })
                      .catch((err) => toast.error(errorMessage(err)))
                  }
                >
                  Delete
                </Button>
              </>
            ) : null
          }
        />
      )}
    </div>
  )
}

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
import {
  Button,
  Card,
  ErrorText,
  Field,
  inputClass,
  Notice,
  pageClass,
  Select,
  TextLink
} from '../components/ui'
import { useToast } from '../components/Toaster'
import { api, errorMessage } from '../lib/api'
import { defaultRamMb, TYPE_BLURB } from '../lib/format'
import { firstFreePort } from '../lib/ports'
import { freeServerName, serverNameError } from '../lib/serverName'

interface Props {
  servers: ServerView[]
  onCancel: () => void
  onCreated: () => void
  onOpen: (id: string) => void
}

/** The kinds of server, by what the user wants to add to the game. */
const TYPE_GROUPS: { title: string; note?: string; types: ServerType[] }[] = [
  {
    title: 'For plugins',
    note: 'Players join with normal Minecraft.',
    types: ['paper', 'purpur']
  },
  {
    title: 'For mods',
    note: 'Players need the same mods installed.',
    types: ['fabric', 'neoforge', 'forge']
  },
  { title: 'Plain Minecraft', types: ['vanilla'] }
]

type Source = 'new' | 'existing'

/** Same characters the main process accepts for a version. */
const VERSION_PATTERN = /^[\w.+-]+$/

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
  const [moreVersions, setMoreVersions] = useState(false)
  const [version, setVersion] = useState('')
  const [builds, setBuilds] = useState<VersionInfo[]>([])
  const [build, setBuild] = useState('')
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  /** For naming a new server; read when its type or version changes, not when the list does. */
  const serversRef = useRef(servers)
  serversRef.current = servers
  /** The new-server name, kept while the user looks at importing a folder instead. */
  const newModeName = useRef<{ name: string; touched: boolean } | null>(null)
  const [parentDir, setParentDir] = useState('')
  const [ramMb, setRamMb] = useState(2048)
  const [port, setPort] = useState(() => firstFreePort(25565, servers))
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
    if (!nameTouched && type && version)
      setName(freeServerName(`${SERVER_TYPE_LABELS[type]} ${version}`, serversRef.current))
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
      ? `${portConflict.name} uses this port too, so they can’t run at the same time.`
      : portFree === false
        ? 'Another program is using this port right now.'
        : portFree
          ? port === 25565
            ? 'Free. Minecraft uses this one by default.'
            : 'This port is free.'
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
  const canNext =
    !nameError &&
    (importMode ? importable && !!type && !!trimmedVersion && !versionError : !!version)
  const canImport =
    importable &&
    !!type &&
    !nameError &&
    !!trimmedVersion &&
    !versionError &&
    (inspection.eulaAccepted || eula) &&
    !creating
  const importTypes = SERVER_TYPES.map((t) => ({ value: t, label: SERVER_TYPE_LABELS[t] }))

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

  const nameField = (
    <Field label="Name" hint={nameError ?? undefined}>
      <input
        aria-label="Name"
        className={inputClass}
        value={name}
        maxLength={48}
        onChange={(e) => {
          setName(e.target.value)
          setNameTouched(true)
        }}
      />
    </Field>
  )

  const versionField = (
    <Field
      label="Minecraft version"
      hint={
        versionError ??
        (importMode && inspection?.mcVersion && version === inspection.mcVersion
          ? 'Found in the folder.'
          : undefined)
      }
    >
      {typeVersion ? (
        <input
          aria-label="Minecraft version"
          className={inputClass}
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
                      label: type ? 'Choose a version' : 'Pick the type first',
                      disabled: true
                    }
                  ]
                : []),
            ...visibleVersions.map((v) => ({
              value: v.id,
              label: v.stable ? v.id : `${v.id}, not finished`
            }))
          ]}
        />
      )}
    </Field>
  )

  const snapshotsBox = !typeVersion && (
    <label className="flex items-center gap-2 text-text-2">
      <input
        type="checkbox"
        className="accent-accent"
        checked={showSnapshots}
        onChange={(e) => setShowSnapshots(e.target.checked)}
      />
      List snapshots and other unfinished versions
    </label>
  )

  const nextButton = (
    <Button variant="primary" disabled={!canNext} onClick={() => setStep(2)}>
      {importMode ? 'Next: memory' : 'Next: memory and folder'}
    </Button>
  )

  return (
    <div className={`${pageClass} max-w-[804px] space-y-4`}>
      <div className="flex h-[34px] items-center justify-between gap-4">
        <h1 className="truncate text-[22px] font-semibold leading-7">
          {step === 1 ? (importMode ? 'Add a server you already have' : 'New server') : trimmedName}
        </h1>
        {step === 1 && servers.length > 0 && <Button onClick={onCancel}>Cancel</Button>}
      </div>

      {error && <ErrorText>{error}</ErrorText>}

      {step === 1 && !importMode && (
        <>
          {TYPE_GROUPS.map((group) => (
            <section key={group.title} aria-label={group.title}>
              <h2 className="mb-2 font-medium">
                {group.title}
                {group.note && <span className="ml-2 font-normal text-muted">{group.note}</span>}
              </h2>
              <div
                className={`grid gap-3 ${group.types.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}
              >
                {group.types.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={t === type}
                    onClick={() => setType(t)}
                    className={`flex flex-col justify-start rounded-card border-2 px-3.5 py-2.5 text-left transition-colors ${
                      t === type
                        ? 'border-mark bg-panel'
                        : 'border-transparent bg-panel hover:bg-panel-2'
                    }`}
                  >
                    <span className="font-semibold">{SERVER_TYPE_LABELS[t]}</span>
                    <span className="text-[13px] leading-[18px] text-muted">{TYPE_BLURB[t]}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}

          <div className="grid grid-cols-2 items-start gap-3 pt-1">
            {nameField}
            {versionField}
          </div>
          {moreVersions && (
            <div className="grid grid-cols-2 items-center gap-3">
              {type && TYPES_WITH_BUILDS.includes(type) ? (
                <Field label={`${SERVER_TYPE_LABELS[type]} build`}>
                  <Select
                    className="w-full"
                    aria-label="Build"
                    value={build}
                    onChange={setBuild}
                    options={[
                      { value: '', label: 'Newest that’s stable' },
                      ...builds.map((b) => ({
                        value: b.id,
                        label: `${b.id}${b.stable ? '' : ', experimental'}`
                      }))
                    ]}
                  />
                </Field>
              ) : (
                <span />
              )}
              <div className="self-end pb-2">{snapshotsBox}</div>
            </div>
          )}
          <div className="flex items-center gap-5">
            <TextLink onClick={() => chooseSource('existing')}>
              I already have a server folder
            </TextLink>
            {!moreVersions && (
              <TextLink onClick={() => setMoreVersions(true)}>Snapshots and builds</TextLink>
            )}
            <span className="flex-1" />
            {nextButton}
          </div>
        </>
      )}

      {step === 1 && importMode && (
        <>
          <Card>
            <div className="space-y-4">
              <ImportFolderPicker
                inspection={inspection}
                picking={picking}
                error={pickError}
                onPick={() => void pickImportFolder()}
              />
              {importable && (
                <>
                  {!type && (
                    <Notice tone="warn">
                      Blockhost can’t tell what type of server this is. Pick it below.
                    </Notice>
                  )}
                  <div className="grid grid-cols-2 items-start gap-3">
                    <Field label="Type">
                      <Select<ServerType | ''>
                        className="w-full"
                        aria-label="Type"
                        value={type ?? ''}
                        onChange={(t) => t && setType(t)}
                        options={
                          type
                            ? importTypes
                            : [
                                { value: '', label: 'Choose a type', disabled: true },
                                ...importTypes
                              ]
                        }
                      />
                    </Field>
                    {versionField}
                    {nameField}
                    <div className="self-end pb-2">{snapshotsBox}</div>
                  </div>
                </>
              )}
            </div>
          </Card>
          <div className="flex items-center justify-between gap-5">
            <TextLink onClick={() => chooseSource('new')}>Make a new server instead</TextLink>
            {importable && nextButton}
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <Card>
            <div className="space-y-5">
              <RamField ramMb={ramMb} totalRamMb={sys?.totalRamMb} onChange={setRamMb} />

              {importMode && inspection ? (
                <Field label="Folder" hint="The server runs from here. Nothing is copied or moved.">
                  <p className="break-all rounded-btn bg-inset px-2.5 py-[7px] font-mono text-[13px]">
                    {inspection.dir}
                  </p>
                </Field>
              ) : (
                <Field label="Folder">
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 flex-1 break-all rounded-btn bg-inset px-2.5 py-[7px] font-mono text-[13px]">
                      {dir}
                    </p>
                    <Button onClick={() => void pickFolder()}>Change folder</Button>
                  </div>
                </Field>
              )}

              {importMode && inspection ? (
                <Field label="Port" hint="From server.properties. You can change it in Settings.">
                  <p className="font-mono text-[13px]">{inspection.port}</p>
                </Field>
              ) : (
                <Field label="Port" hint={portHint}>
                  <input
                    type="number"
                    aria-label="Port"
                    className={`${inputClass} !w-32`}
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
            </div>
          </Card>
          <div className="flex items-center justify-between">
            <Button disabled={creating} onClick={() => setStep(1)}>
              Back
            </Button>
            {importMode ? (
              <Button variant="primary" disabled={!canImport} onClick={() => void runImport()}>
                {creating ? 'Adding…' : 'Add server'}
              </Button>
            ) : (
              <Button variant="primary" disabled={!canCreate} onClick={() => void create()}>
                {creating ? 'Creating…' : 'Create server'}
              </Button>
            )}
          </div>
        </>
      )}

      {step === 3 && createdId && type && (
        <InstallPanel
          serverId={createdId}
          type={type}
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
                  Try again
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
                  Remove this server
                </Button>
              </>
            ) : null
          }
        />
      )}
    </div>
  )
}

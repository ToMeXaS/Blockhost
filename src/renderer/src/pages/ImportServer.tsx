import { useEffect, useState } from 'react'
import {
  SERVER_TYPES,
  SERVER_TYPE_LABELS,
  type ImportInspection,
  type ServerType,
  type ServerView,
  type SystemInfo,
  type VersionInfo
} from '../../../shared/types'
import { EulaCheckbox } from '../components/EulaCheckbox'
import { ImportIcon } from '../components/icons'
import { RamField } from '../components/RamField'
import { Button, Card, ErrorText, Field, inputClass, Notice, TextLink } from '../components/ui'
import { api, errorMessage } from '../lib/api'
import { defaultRamMb } from '../lib/format'
import { serverNameError } from '../lib/serverName'

/** Same characters the main process accepts for a version. */
const VERSION_PATTERN = /^[\w.+-]+$/

interface Props {
  servers: ServerView[]
  onCancel: () => void
  onCreated: () => void
  onOpen: (id: string) => void
}

export function ImportServer({ servers, onCancel, onCreated, onOpen }: Props) {
  const [sys, setSys] = useState<SystemInfo | null>(null)
  const [inspection, setInspection] = useState<ImportInspection | null>(null)
  const [picking, setPicking] = useState(false)
  const [pickError, setPickError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [type, setType] = useState<ServerType | ''>('')
  const [version, setVersion] = useState('')
  const [versions, setVersions] = useState<VersionInfo[]>([])
  const [ramMb, setRamMb] = useState(2048)
  const [eula, setEula] = useState(false)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api
      .systemInfo()
      .then((info) => {
        setSys(info)
        setRamMb(defaultRamMb(info.totalRamMb))
      })
      .catch(() => {
        // The slider still works with its fallback range.
      })
  }, [])

  useEffect(() => {
    setVersions([])
    if (!type) return
    let cancelled = false
    api
      .listVersions(type)
      .then((list) => {
        if (!cancelled) setVersions(list)
      })
      .catch(() => {
        // Suggestions only: typing a version still works offline.
      })
    return () => {
      cancelled = true
    }
  }, [type])

  async function pick() {
    setPicking(true)
    setPickError(null)
    try {
      const result = await api.pickImportDir()
      if (!result) return
      setInspection(result)
      setName(result.name)
      setType(result.type ?? '')
      setVersion(result.mcVersion ?? '')
      setEula(false)
      setError(null)
    } catch (err) {
      setPickError(errorMessage(err))
    } finally {
      setPicking(false)
    }
  }

  const importable = inspection !== null && inspection.launch !== null
  const nameError = serverNameError(name, servers)
  const trimmedVersion = version.trim()
  const versionError = !trimmedVersion
    ? "We couldn't find the version. Enter the one this server runs, e.g. 1.21.4."
    : !VERSION_PATTERN.test(trimmedVersion)
      ? 'Use only letters, numbers, dots and dashes, e.g. 1.21.4.'
      : !/^\d+(?:\.\d+)*/.test(trimmedVersion)
        ? 'Enter a Minecraft version like 1.21.4.'
        : null
  const eulaOk = inspection?.eulaAccepted || eula
  const canImport = importable && !nameError && !!type && !versionError && eulaOk && !importing

  async function runImport() {
    if (!inspection || !type) return
    setImporting(true)
    setError(null)
    try {
      const server = await api.importServer({
        dir: inspection.dir,
        name: name.trim(),
        type,
        mcVersion: trimmedVersion,
        ramMb,
        eulaAccepted: eula || inspection.eulaAccepted
      })
      onCreated()
      onOpen(server.id)
    } catch (err) {
      setError(errorMessage(err))
      setImporting(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 px-8 py-7">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">Import a server</h1>
          <p className="mt-1 text-sm text-muted">
            Use a server folder you already have. Nothing is copied or moved.
          </p>
        </div>
        {!importable && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>

      {!inspection && (
        <Card
          title="Choose the server folder"
          description="Pick the folder that holds your server's .jar file and server.properties."
        >
          <div className="space-y-4">
            <Button variant="primary" disabled={picking} onClick={() => void pick()}>
              <ImportIcon className="h-4 w-4" />
              {picking ? 'Opening…' : 'Choose folder…'}
            </Button>
            {pickError && <ErrorText>{pickError}</ErrorText>}
          </div>
        </Card>
      )}

      {inspection && !importable && (
        <Card>
          <div className="space-y-4">
            <p className="break-all font-mono text-[13px] text-muted">{inspection.dir}</p>
            <Notice tone="danger">
              <p className="font-medium">This folder doesn't look like a Minecraft server.</p>
              {inspection.warnings.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {inspection.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
            </Notice>
            {pickError && <ErrorText>{pickError}</ErrorText>}
            <Button variant="primary" disabled={picking || importing} onClick={() => void pick()}>
              {picking ? 'Opening…' : 'Choose another folder…'}
            </Button>
          </div>
        </Card>
      )}

      {inspection && importable && (
        <Card
          title="Review"
          description="Blockhost filled these in from the folder. Check them before importing."
        >
          <div className="space-y-5">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0 break-all font-mono text-[13px] text-muted">{inspection.dir}</p>
              <TextLink disabled={picking || importing} onClick={() => void pick()}>
                Change…
              </TextLink>
            </div>
            {pickError && <ErrorText>{pickError}</ErrorText>}

            {inspection.warnings.map((w) => (
              <Notice key={w} tone="warn">
                {w}
              </Notice>
            ))}

            <Field label="Server name" hint={nameError ?? undefined}>
              <input
                className={inputClass}
                value={name}
                maxLength={48}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>

            <Field
              label="Server type"
              hint={type ? undefined : "We couldn't tell what type this server is. Pick one."}
            >
              <select
                className={inputClass}
                value={type}
                onChange={(e) => setType(e.target.value as ServerType)}
              >
                {!type && (
                  <option value="" disabled>
                    Choose a type…
                  </option>
                )}
                {SERVER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {SERVER_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Minecraft version" hint={versionError ?? undefined}>
              <input
                className={`${inputClass} font-mono`}
                value={version}
                list="import-versions"
                maxLength={64}
                placeholder="1.21.4"
                onChange={(e) => setVersion(e.target.value)}
              />
              <datalist id="import-versions">
                {versions.map((v) => (
                  <option key={v.id} value={v.id} />
                ))}
              </datalist>
            </Field>

            <RamField ramMb={ramMb} totalRamMb={sys?.totalRamMb} onChange={setRamMb} />

            <Field
              label="Port"
              hint="From server.properties. You can change it later under Config."
            >
              <p className="font-mono text-sm text-text-2">{inspection.port}</p>
            </Field>

            {!inspection.eulaAccepted && <EulaCheckbox checked={eula} onChange={setEula} />}

            {error && <ErrorText>{error}</ErrorText>}

            <div className="flex justify-end gap-2">
              <Button onClick={onCancel}>Cancel</Button>
              <Button variant="primary" disabled={!canImport} onClick={() => void runImport()}>
                {importing ? 'Importing…' : 'Import server'}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}

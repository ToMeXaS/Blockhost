import { useContext, useEffect, useMemo, useState } from 'react'
import { parseDocument } from 'yaml'
import type {
  ConfigFileContent,
  ConfigFileInfo,
  ConfigNode,
  ConfigValue,
  ServerView
} from '../../../../../shared/types'
import { ChevronRightIcon } from '../../../components/icons'
import { Button, ErrorText, inputClass, Switch, TextLink } from '../../../components/ui'
import { useDraft, type DraftRegistry } from '../../../hooks/useDrafts'
import { api, errorMessage } from '../../../lib/api'
import {
  commentText,
  keyLabel,
  pathKey,
  yamlSections,
  type YamlSection
} from '../../../lib/yamlTree'
import { GroupPanel, Row, SettingsSearch } from './parts'

type Mode = 'form' | 'text'

/** Files with at most this many settings show them all at once. */
const OPEN_UP_TO = 12

/**
 * One of the server's yml files, as a form or as text. During a search it shows what matches, or
 * nothing at all.
 */
export function ConfigFileSettings({
  server,
  file,
  registry,
  onMatches,
  onOpen
}: {
  server: ServerView
  file: ConfigFileInfo
  registry: DraftRegistry
  /** How many settings match the search; undefined until the file is read. */
  onMatches: (fileId: string, count: number | undefined) => void
  /** Leaves the search for this file. */
  onOpen: () => void
}) {
  const { query } = useContext(SettingsSearch)
  const [content, setContent] = useState<ConfigFileContent | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('form')
  const [edits, setEdits] = useState<Map<string, ConfigValue>>(new Map())
  const [text, setText] = useState('')

  function load() {
    return api.readConfigFile(server.id, file.id).then((c) => {
      setContent(c)
      setText(c.text)
      setEdits(new Map())
      if (c.error) setMode('text')
    })
  }

  useEffect(() => {
    load().catch((err) => setLoadError(errorMessage(err)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.id, file.id])

  const eolless = (t: string): string => t.replace(/\r\n/g, '\n')
  const textDirty = content !== null && eolless(text) !== eolless(content.text)
  const changes = mode === 'form' ? edits.size : textDirty ? 1 : 0

  const problem = useMemo(
    () =>
      mode === 'text' ? parseDocument(text, { version: '1.1' }).errors[0]?.message : undefined,
    [mode, text]
  )
  const sections = useMemo(
    () => (content ? yamlSections(content.nodes, query, edits) : []),
    [content, query, edits]
  )
  const total = sections.reduce((sum, s) => sum + s.count, 0)

  const known = content !== null || loadError !== null
  useEffect(() => onMatches(file.id, known ? total : undefined), [onMatches, file.id, known, total])

  useDraft(
    registry,
    file.id,
    {
      count: changes,
      blocked:
        problem && `${file.label} has a mistake: ${problem.split('\n')[0]!.replace(/:$/, '')}`,
      restart: true
    },
    {
      save: async () => {
        await api.writeConfigFile(
          server.id,
          file.id,
          mode === 'text'
            ? { mode: 'raw', text }
            : {
                mode: 'values',
                edits: [...edits].map(([key, value]) => ({
                  path: JSON.parse(key) as string[],
                  value: Array.isArray(value) ? value.filter((item) => item.trim() !== '') : value
                }))
              }
        )
        await load()
      },
      discard: () => {
        setEdits(new Map())
        if (content) setText(content.text)
      }
    }
  )

  function edit(node: ConfigNode, value: ConfigValue) {
    setEdits((prev) => {
      const next = new Map(prev)
      const compare = Array.isArray(value) ? value.filter((item) => item.trim() !== '') : value
      if (JSON.stringify(compare) === JSON.stringify(node.value)) next.delete(pathKey(node.path))
      else next.set(pathKey(node.path), value)
      return next
    })
  }

  if (query && total === 0) return null

  const canSwitch = changes === 0 && content !== null && !content.error
  const openText = canSwitch ? () => setMode('text') : undefined

  let body
  if (!content)
    body = loadError ? <ErrorText>{loadError}</ErrorText> : <p className="text-muted">Loading…</p>
  else if (query && mode === 'text')
    body = (
      <div className="flex items-center justify-between gap-4">
        <p className="text-muted">
          {total} {total === 1 ? 'setting matches' : 'settings match'}. This file is open as text.
        </p>
        <Button onClick={onOpen}>Open the file</Button>
      </div>
    )
  else if (mode === 'text')
    body = (
      <div className="space-y-3">
        {content.error && !textDirty && (
          <ErrorText>
            This file has a mistake in it, so it can only be edited as text: {content.error}
          </ErrorText>
        )}
        <textarea
          className={`${inputClass} block h-[calc(100vh-330px)] min-h-64 font-mono !text-[13px] leading-relaxed`}
          spellCheck={false}
          aria-label={`${file.label} as text`}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>
    )
  else if (sections.length === 0) body = <p className="text-muted">This file has no settings.</p>
  else
    body = (
      <div>
        {sections.map((section) => (
          <FileSection
            key={`${section.id}:${query ? 'search' : ''}`}
            section={section}
            initiallyOpen={query !== '' || sections.length === 1 || total <= OPEN_UP_TO}
            edits={edits}
            onEdit={edit}
            onText={openText}
          />
        ))}
      </div>
    )

  return (
    <GroupPanel
      title={file.label}
      aside={
        content &&
        !query &&
        !content.error && (
          <Button
            size="sm"
            disabled={!canSwitch}
            title={canSwitch ? undefined : 'Save or discard your changes first'}
            onClick={() => setMode(mode === 'form' ? 'text' : 'form')}
          >
            {mode === 'form' ? 'Edit as text' : 'Back to the list'}
          </Button>
        )
      }
    >
      {body}
    </GroupPanel>
  )
}

/** One top-level part of the file, folded until it is opened. */
function FileSection({
  section,
  initiallyOpen,
  edits,
  onEdit,
  onText
}: {
  section: YamlSection
  initiallyOpen: boolean
  edits: Map<string, ConfigValue>
  onEdit: (node: ConfigNode, value: ConfigValue) => void
  onText?: () => void
}) {
  const [open, setOpen] = useState(initiallyOpen)
  const edited = section.groups.some((g) => g.nodes.some((n) => edits.has(pathKey(n.path))))
  return (
    <div className="group/part border-t border-border first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="-mx-2 flex w-[calc(100%+16px)] items-center gap-2 rounded-btn px-2 py-2.5 text-left hover:bg-panel-2 focus-visible:-outline-offset-2"
      >
        <ChevronRightIcon
          className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-90' : ''}`}
        />
        <span className="min-w-0 flex-1 truncate font-medium" title={section.label}>
          {keyLabel(section.label)}
        </span>
        {edited && (
          <span
            role="img"
            aria-label="Unsaved changes"
            title="Unsaved changes"
            className="h-2 w-2 shrink-0 bg-mark"
          />
        )}
        <span className="shrink-0 text-[13px] text-muted">
          {section.count} {section.count === 1 ? 'setting' : 'settings'}
        </span>
      </button>
      {open && (
        <div className="pb-4 pl-6 pt-1 group-last/part:pb-0">
          {section.description && (
            <p className="mb-3 whitespace-pre-line text-[13px] text-muted">
              {commentText(section.description)}
            </p>
          )}
          {section.groups.map((group) => (
            <div key={group.parent} className="mt-4 first:mt-0">
              {group.parent !== '' && (
                <h3 className="mb-2.5 text-[13px] font-medium text-muted" title={group.parent}>
                  {group.parent.split('.').map(keyLabel).join(' / ')}
                </h3>
              )}
              {group.nodes.map((node) => {
                const value = edits.get(pathKey(node.path)) ?? node.value
                const key = node.path.at(-1)!
                return (
                  <Row
                    key={pathKey(node.path)}
                    title={keyLabel(key)}
                    keyName={key}
                    wide={node.kind === 'list' || node.kind === 'complex'}
                    helper={
                      node.comment && (
                        <span className="whitespace-pre-line">{commentText(node.comment)}</span>
                      )
                    }
                  >
                    <ValueInput
                      node={node}
                      value={value}
                      onChange={(v) => onEdit(node, v)}
                      onText={onText}
                    />
                  </Row>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function ValueInput({
  node,
  value,
  onChange,
  onText
}: {
  node: ConfigNode
  value: ConfigValue | undefined
  onChange: (value: ConfigValue) => void
  /** Switches the file to text; missing while there are unsaved changes. */
  onText?: () => void
}) {
  const label = node.path.join('.')
  switch (node.kind) {
    case 'bool':
      return <Switch checked={value === true} onChange={onChange} label={label} />
    case 'number':
      return (
        <NumberInput
          label={label}
          value={value as number}
          float={/\./.test(node.source ?? '')}
          onChange={onChange}
        />
      )
    case 'string':
      return (
        <input
          className={`${inputClass} !w-56`}
          aria-label={label}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'list':
      return (
        <textarea
          className={`${inputClass} block font-mono !text-[13px]`}
          aria-label={`${label} (one per line)`}
          rows={Math.min(8, Math.max(2, (value as string[]).length + 1))}
          value={(value as string[]).join('\n')}
          onChange={(e) => onChange(e.target.value.split('\n'))}
        />
      )
    default:
      return (
        <div className="space-y-1.5">
          <pre className="max-h-40 overflow-auto rounded-btn bg-inset p-2.5 font-mono text-xs text-text-2">
            {String(value ?? '') || '(empty)'}
          </pre>
          <TextLink disabled={!onText} onClick={() => onText?.()}>
            Edit as text
          </TextLink>
        </div>
      )
  }
}

function NumberInput({
  label,
  value,
  float,
  onChange
}: {
  label: string
  value: number
  float: boolean
  onChange: (value: number) => void
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    if (Number(text) !== value) setText(String(value))
    // only resync when the value changes from outside (e.g. Discard)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  return (
    <input
      className={`${inputClass} !w-28`}
      type="number"
      step={float ? 'any' : 1}
      aria-label={label}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        const n = Number(e.target.value)
        if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(float ? n : Math.round(n))
      }}
      onBlur={() => setText(String(value))}
    />
  )
}

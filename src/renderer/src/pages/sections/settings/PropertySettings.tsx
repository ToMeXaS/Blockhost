import { useContext, useState } from 'react'
import { CloseIcon } from '../../../components/icons'
import { Button, inputClass, Select, Switch } from '../../../components/ui'
import type { PropertyDraft } from '../../../hooks/usePropertyDraft'
import {
  optionLabel,
  type PropertyDef,
  type PropertyGroup,
  type PropertyRowModel
} from '../../../lib/propertyCatalog'
import { Row, SettingsSearch } from './parts'

const KEY_PATTERN = /^[^\s=:#!\\]+$/

/** One category of server.properties. */
export function PropertySettings({
  group,
  properties
}: {
  group: PropertyGroup
  properties: PropertyDraft
}) {
  const { query } = useContext(SettingsSearch)
  const { entries, set } = properties
  return (
    <div>
      {group.rows.map((row) =>
        row.def ? (
          <KnownRow
            key={row.key}
            def={row.def}
            value={row.value}
            onChange={(v) => set(row.key, v)}
          />
        ) : (
          <OtherRow
            key={row.key}
            row={row}
            onChange={(v) => set(row.key, v)}
            onRemove={() => set(row.key, null)}
          />
        )
      )}
      {group.id === 'other' && !query && (
        <AddRow taken={(key) => (entries ?? []).some((e) => e.key === key)} onAdd={set} />
      )}
    </div>
  )
}

function KnownRow({
  def,
  value,
  onChange
}: {
  def: PropertyDef
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Row title={def.label} keyName={def.key} helper={def.description}>
      {value !== def.default && (
        <Button
          size="sm"
          variant="ghost"
          className="opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100"
          aria-label={`Reset ${def.label} to its default`}
          title={`Default: ${def.default === '' ? 'empty' : def.default}`}
          onClick={() => onChange(def.default)}
        >
          Reset
        </Button>
      )}
      <PropertyInput def={def} value={value} onChange={onChange} />
    </Row>
  )
}

function PropertyInput({
  def,
  value,
  onChange
}: {
  def: PropertyDef
  value: string
  onChange: (value: string) => void
}) {
  if (def.kind === 'bool')
    return (
      <Switch
        checked={value === 'true'}
        onChange={(v) => onChange(v ? 'true' : 'false')}
        label={def.label}
      />
    )
  if (def.kind === 'select') {
    // Keep values the catalog doesn't know (older versions, e.g. level-type=default).
    const options = def.options?.includes(value) ? def.options : [value, ...(def.options ?? [])]
    return (
      <Select
        className="w-48"
        aria-label={def.label}
        value={value}
        onChange={onChange}
        options={options.map((option) => ({ value: option, label: optionLabel(option) }))}
      />
    )
  }
  if (def.kind === 'number')
    return (
      <input
        className={`${inputClass} !w-28`}
        type="number"
        aria-label={def.label}
        min={def.min}
        max={def.max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          const n = Number(value)
          if (value === '' || !Number.isFinite(n)) return onChange(def.default)
          const clamped = Math.min(def.max ?? n, Math.max(def.min ?? n, Math.round(n)))
          if (String(clamped) !== value) onChange(String(clamped))
        }}
      />
    )
  return (
    <input
      className={`${inputClass} !w-56`}
      aria-label={def.label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

function OtherRow({
  row,
  onChange,
  onRemove
}: {
  row: PropertyRowModel
  onChange: (value: string) => void
  onRemove: () => void
}) {
  return (
    <Row title={<span className="break-all font-mono text-[13px] font-normal">{row.key}</span>}>
      <input
        className={`${inputClass} !w-56`}
        aria-label={row.key}
        value={row.value}
        onChange={(e) => onChange(e.target.value)}
      />
      <Button
        className="w-[34px] !px-0"
        aria-label={`Remove ${row.key}`}
        title="Remove"
        onClick={onRemove}
      >
        <CloseIcon className="h-4 w-4" />
      </Button>
    </Row>
  )
}

function AddRow({
  taken,
  onAdd
}: {
  taken: (key: string) => boolean
  onAdd: (key: string, value: string) => void
}) {
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const valid = KEY_PATTERN.test(key) && !taken(key)
  function add() {
    if (!valid) return
    onAdd(key, value)
    setKey('')
    setValue('')
  }
  return (
    <form
      className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0"
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
    >
      <div>
        <p className="font-medium">Add a line to server.properties</p>
        <p className="mt-0.5 text-[13px] text-muted">
          {key && taken(key)
            ? 'That one is already in the file.'
            : 'For settings a plugin or mod tells you to add.'}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <input
          className={`${inputClass} font-mono !text-[13px]`}
          placeholder="name"
          aria-label="Name of the new line"
          spellCheck={false}
          value={key}
          onChange={(e) => setKey(e.target.value.trim())}
        />
        <input
          className={inputClass}
          placeholder="value"
          aria-label="Value of the new line"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" disabled={!valid}>
          Add
        </Button>
      </div>
    </form>
  )
}

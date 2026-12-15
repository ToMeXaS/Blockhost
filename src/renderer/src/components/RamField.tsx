import { formatRam, maxRamMb } from '../lib/format'
import { Field } from './ui'

/** The memory slider used when creating or importing a server. */
export function RamField({
  ramMb,
  totalRamMb,
  onChange
}: {
  ramMb: number
  /** The PC's RAM; unknown while system info loads. */
  totalRamMb?: number
  onChange: (mb: number) => void
}) {
  return (
    <Field
      label={`Memory: ${formatRam(ramMb)}`}
      hint={
        totalRamMb !== undefined
          ? `Your PC has ${formatRam(totalRamMb)} of RAM. 2–4 GB is plenty for a few friends; modpacks need 6 GB or more.`
          : undefined
      }
    >
      <input
        type="range"
        className="w-full accent-accent"
        min={1024}
        max={totalRamMb !== undefined ? maxRamMb(totalRamMb) : 8192}
        step={512}
        value={ramMb}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </Field>
  )
}

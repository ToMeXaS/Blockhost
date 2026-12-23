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
      label="Memory"
      hint={
        totalRamMb !== undefined
          ? `This PC has ${Math.round(totalRamMb / 1024)} GB. 2 to 4 GB is plenty for a few friends, modpacks need 6 GB or more.`
          : undefined
      }
    >
      <div className="flex items-center gap-3">
        <input
          type="range"
          aria-label="Memory"
          aria-valuetext={formatRam(ramMb)}
          className="flex-1 accent-accent"
          min={1024}
          max={totalRamMb !== undefined ? maxRamMb(totalRamMb) : 8192}
          step={512}
          value={ramMb}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="w-14 text-right font-medium">{formatRam(ramMb)}</span>
      </div>
    </Field>
  )
}

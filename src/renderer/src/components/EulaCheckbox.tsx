import { api } from '../lib/api'

const EULA_URL = 'https://aka.ms/MinecraftEULA'

/** "I accept the Minecraft EULA" checkbox, with a link to the agreement. */
export function EulaCheckbox({
  checked,
  onChange
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="flex items-start gap-2 text-sm text-text-2">
      <input
        type="checkbox"
        className="mt-1 accent-accent"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        I accept the{' '}
        <button
          type="button"
          className="text-link underline"
          onClick={() => void api.openExternal(EULA_URL)}
        >
          Minecraft End User License Agreement
        </button>
        . Mojang requires this to run a server.
      </span>
    </label>
  )
}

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
        I accept Minecraft’s{' '}
        <button
          type="button"
          className="text-link hover:underline"
          onClick={() => void api.openExternal(EULA_URL)}
        >
          license agreement
        </button>
        . Mojang asks this of everyone who runs a server.
      </span>
    </label>
  )
}

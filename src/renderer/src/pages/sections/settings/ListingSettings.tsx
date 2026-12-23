import {
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent
} from 'react'
import type { ServerView } from '../../../../../shared/types'
import { BlockTile } from '../../../components/BlockTile'
import { ServerIcon } from '../../../components/ServerIcon'
import { useToast } from '../../../components/Toaster'
import { Button, ErrorText, inputClass } from '../../../components/ui'
import type { IconDraft } from '../../../hooks/useIconDraft'
import type { PropertyDraft } from '../../../hooks/usePropertyDraft'
import { useServerBlock } from '../../../hooks/useServerBlocks'
import { useServerIcon } from '../../../hooks/useServerIcon'
import { errorMessage } from '../../../lib/api'
import { toIconPng } from '../../../lib/iconCrop'
import {
  insertAt,
  joinMotd,
  MC_COLORS,
  MC_FORMATS,
  MOTD_LINE_LIMIT,
  splitMotd,
  visibleLength
} from '../../../lib/motd'
import { propertyDefault } from '../../../lib/propertyCatalog'
import { MotdPreview } from './MotdPreview'
import { SettingRow } from './parts'

type Line = 0 | 1

/** Where the colour buttons put their codes: the last focused line and its selection. */
interface Caret {
  line: Line
  start: number
  end: number
}

const FORMAT_STYLES: Record<string, { text: string; className: string }> = {
  l: { text: 'B', className: 'font-bold' },
  o: { text: 'I', className: 'italic' },
  n: { text: 'U', className: 'underline' },
  m: { text: 'S', className: 'line-through' },
  r: { text: 'Reset', className: '' }
}

const PREVIEW_ICON = 56

/** How the server looks in Minecraft's multiplayer list: its icon and two lines of text. */
export function ListingSettings({
  server,
  online,
  maxPlayers,
  properties,
  icon
}: {
  server: ServerView
  online: string[]
  maxPlayers: number | null
  properties: PropertyDraft
  icon: IconDraft
}) {
  const toast = useToast()
  const savedIcon = useServerIcon(server.id)
  const block = useServerBlock(server.id)
  const [choosing, setChoosing] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const caret = useRef<Caret | null>(null)
  const inputs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)]

  const { entries } = properties
  const loaded = entries !== null
  const motd = entries?.find((e) => e.key === 'motd')?.value ?? propertyDefault('motd') ?? ''
  const lines = loaded ? splitMotd(motd) : (['', ''] as [string, string])
  const hasIcon = icon.edit === undefined ? Boolean(savedIcon) : icon.edit !== null

  async function chooseIcon(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Clear so picking the same file again still fires a change.
    e.target.value = ''
    if (!file) return
    setChoosing(true)
    try {
      icon.set(await toIconPng(file))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setChoosing(false)
    }
  }

  function setLine(line: Line, value: string) {
    properties.set('motd', line === 0 ? joinMotd(value, lines[1]) : joinMotd(lines[0], value))
  }

  function track(line: Line) {
    return (e: SyntheticEvent<HTMLInputElement>) => {
      const el = e.currentTarget
      const end = el.value.length
      caret.current = { line, start: el.selectionStart ?? end, end: el.selectionEnd ?? end }
    }
  }

  function apply(code: string) {
    // Before either line has been focused, codes go at the end of the first one.
    const target = caret.current ?? { line: 0, start: lines[0].length, end: lines[0].length }
    const text = lines[target.line]
    const result = insertAt(
      text,
      Math.min(target.start, text.length),
      Math.min(target.end, text.length),
      code
    )
    setLine(target.line, result.value)
    caret.current = { line: target.line, start: result.caret, end: result.caret }
    requestAnimationFrame(() => {
      const input = inputs[target.line].current
      if (!input) return
      input.focus()
      input.setSelectionRange(result.caret, result.caret)
    })
  }

  // Keep the buttons from stealing focus, so the caret stays visible in the line.
  const keepFocus = (e: MouseEvent) => e.preventDefault()

  let picture: ReactNode = <ServerIcon serverId={server.id} size={PREVIEW_ICON} />
  if (icon.edit)
    picture = (
      <img
        src={`data:image/png;base64,${icon.edit}`}
        alt="New server icon"
        width={PREVIEW_ICON}
        height={PREVIEW_ICON}
        draggable={false}
        style={{ imageRendering: 'pixelated', width: PREVIEW_ICON, height: PREVIEW_ICON }}
        className="shrink-0 rounded-sm"
      />
    )
  else if (icon.edit === null && block)
    picture = <BlockTile block={block} size={PREVIEW_ICON} className="shrink-0" />

  const lineRow = (line: Line) => {
    const length = visibleLength(lines[line])
    const long = length > MOTD_LINE_LIMIT
    return (
      <SettingRow
        id={line === 0 ? 'motd1' : 'motd2'}
        wide
        helper={line === 0 ? 'Shown under the server name.' : 'Leave empty for one line.'}
      >
        <input
          ref={inputs[line]}
          aria-label={line === 0 ? 'First line' : 'Second line'}
          className={`${inputClass} font-mono !text-[13px]`}
          value={lines[line]}
          disabled={!loaded}
          placeholder={loaded ? '' : 'Loading…'}
          spellCheck={false}
          onChange={(e) => {
            setLine(line, e.target.value)
            track(line)(e)
          }}
          onFocus={track(line)}
          onSelect={track(line)}
        />
        {long && (
          <p className="mt-1 text-[13px] text-warn">
            {length} characters. Minecraft cuts it off after about {MOTD_LINE_LIMIT}.
          </p>
        )}
      </SettingRow>
    )
  }

  return (
    <div>
      <p className="-mt-2 mb-2.5 text-[13px] text-muted">
        How your server looks in Minecraft’s multiplayer list.
      </p>
      <div className="mb-3">
        <MotdPreview
          picture={picture}
          name={server.name}
          line1={lines[0]}
          line2={lines[1]}
          online={online.length}
          max={maxPlayers}
        />
      </div>
      {properties.error && <ErrorText>{properties.error}</ErrorText>}
      <div>
        <SettingRow
          id="icon"
          helper={
            hasIcon
              ? 'Any image. Blockhost crops it to 64 by 64.'
              : 'Any image, cropped to 64 by 64. Without one, players see Minecraft’s default picture.'
          }
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void chooseIcon(e)}
          />
          {hasIcon && (
            <Button
              variant="danger"
              // Dropping an image that was never saved is the same as not having chosen one.
              onClick={() => icon.set(savedIcon ? null : undefined)}
            >
              Remove
            </Button>
          )}
          <Button disabled={choosing} onClick={() => fileRef.current?.click()}>
            {hasIcon ? 'Choose another image' : 'Choose image'}
          </Button>
        </SettingRow>
        {lineRow(0)}
        {lineRow(1)}
        <SettingRow
          id="motdStyle"
          helper="Click where it should start in a line, then pick a color or a style."
        >
          <div className="space-y-2">
            <div role="group" aria-label="Colors" className="grid grid-cols-8 gap-1">
              {Object.entries(MC_COLORS).map(([code, { name, hex }]) => (
                <button
                  key={code}
                  type="button"
                  title={name}
                  aria-label={`Color: ${name}`}
                  disabled={!loaded}
                  onMouseDown={keepFocus}
                  onClick={() => apply(code)}
                  style={{ background: hex }}
                  className="keycap h-[26px] w-[26px] rounded-sm outline-1 -outline-offset-1 outline-white/15 disabled:cursor-not-allowed disabled:opacity-50"
                />
              ))}
            </div>
            <div role="group" aria-label="Styles" className="flex justify-end gap-1">
              {MC_FORMATS.map(({ code, label }) => (
                <Button
                  key={code}
                  size="sm"
                  title={label}
                  aria-label={`Style: ${label}`}
                  disabled={!loaded}
                  onMouseDown={keepFocus}
                  onClick={() => apply(code)}
                  className={code === 'r' ? '' : 'w-8 !px-0 font-mono'}
                >
                  <span className={FORMAT_STYLES[code]!.className}>
                    {FORMAT_STYLES[code]!.text}
                  </span>
                </Button>
              ))}
            </div>
          </div>
        </SettingRow>
      </div>
    </div>
  )
}

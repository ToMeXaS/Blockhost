import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent,
  type SyntheticEvent
} from 'react'
import type { ServerView } from '../../../shared/types'
import { refreshServerIcon, useServerIcon } from '../hooks/useServerIcon'
import { useUnsavedChanges } from '../hooks/useUnsavedChanges'
import { api, errorMessage } from '../lib/api'
import { withProperty } from '../lib/dashboard'
import { toIconPng } from '../lib/iconCrop'
import {
  insertAt,
  joinMotd,
  MC_COLORS,
  MC_FORMATS,
  MOTD_LINE_LIMIT,
  splitMotd,
  visibleLength
} from '../lib/motd'
import { MotdPreview } from './MotdPreview'
import { ServerIcon } from './ServerIcon'
import { useToast } from './Toaster'
import { Button, Card, ErrorText, Field, inputClass, Notice } from './ui'

interface Props {
  server: ServerView
  online: string[]
  maxPlayers: number | null
  onChanged: () => void
}

const DEFAULT_MOTD = 'A Minecraft Server'

type Line = 0 | 1

/** Where toolbar codes go: the last focused line and its selection. */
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

const iconUrl = (base64: string) => `data:image/png;base64,${base64}`

function GroupHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-4">
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      <p className="mt-0.5 text-xs text-muted">{description}</p>
    </div>
  )
}

/** Settings card for the server icon and MOTD, with a live multiplayer-list preview. */
export function ServerListingCard({ server, online, maxPlayers, onChanged }: Props) {
  const toast = useToast()
  const savedIcon = useServerIcon(server.id)
  const running = server.status !== 'stopped' && server.status !== 'crashed'

  // Icon
  const [iconDraft, setIconDraft] = useState<string | null>(null)
  const [iconBusy, setIconBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // MOTD
  const [saved, setSaved] = useState<[string, string] | null>(null)
  const [lines, setLines] = useState<[string, string]>(['', ''])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [motdBusy, setMotdBusy] = useState(false)
  const caret = useRef<Caret | null>(null)
  const inputs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)]

  useEffect(() => {
    let active = true
    api
      .readProperties(server.id)
      .then((entries) => {
        if (!active) return
        const motd = entries.find((e) => e.key === 'motd')?.value ?? DEFAULT_MOTD
        const split = splitMotd(motd)
        setSaved(split)
        setLines(split)
      })
      .catch((err) => active && setLoadError(errorMessage(err)))
    return () => {
      active = false
    }
  }, [server.id])

  const dirty = saved !== null && (lines[0] !== saved[0] || lines[1] !== saved[1])
  useUnsavedChanges((dirty ? 1 : 0) + (iconDraft === null ? 0 : 1))

  async function chooseIcon(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Clear so picking the same file again still fires a change.
    e.target.value = ''
    if (!file) return
    try {
      setIconDraft(await toIconPng(file))
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function saveIcon(base64: string | null) {
    setIconBusy(true)
    try {
      await api.setIcon(server.id, base64)
      refreshServerIcon(server.id)
      setIconDraft(null)
      toast.success(base64 ? 'Icon saved.' : 'Icon removed.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setIconBusy(false)
    }
  }

  function setLine(line: Line, value: string) {
    setLines((prev) => (line === 0 ? [value, prev[1]] : [prev[0], value]))
  }

  function track(line: Line) {
    return (e: SyntheticEvent<HTMLInputElement>) => {
      const el = e.currentTarget
      const end = el.value.length
      caret.current = { line, start: el.selectionStart ?? end, end: el.selectionEnd ?? end }
    }
  }

  function apply(code: string) {
    // Before either line has been focused, codes go at the end of line 1.
    const target = caret.current ?? { line: 0, start: lines[0].length, end: lines[0].length }
    const result = insertAt(lines[target.line], target.start, target.end, code)
    setLine(target.line, result.value)
    caret.current = { line: target.line, start: result.caret, end: result.caret }
    requestAnimationFrame(() => {
      const input = inputs[target.line].current
      if (!input) return
      input.focus()
      input.setSelectionRange(result.caret, result.caret)
    })
  }

  async function saveMotd() {
    setMotdBusy(true)
    try {
      const entries = await api.readProperties(server.id)
      await api.writeProperties(server.id, withProperty(entries, 'motd', joinMotd(...lines)))
      setSaved(lines)
      onChanged()
      toast.success(running ? 'Saved. Restart the server to apply it.' : 'Saved.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setMotdBusy(false)
    }
  }

  // Keep toolbar clicks from stealing focus, so the caret stays visible in the line.
  const keepFocus = (e: MouseEvent) => e.preventDefault()
  const loaded = saved !== null

  return (
    <Card
      title="Server listing"
      description="How your server appears in the Minecraft multiplayer list."
    >
      <div className="space-y-4">
        <MotdPreview
          icon={iconDraft ? iconUrl(iconDraft) : null}
          serverId={server.id}
          name={server.name}
          line1={lines[0]}
          line2={lines[1]}
          online={online.length}
          max={maxPlayers}
        />
        {running && <Notice tone="info">Players see changes after the server restarts.</Notice>}

        <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
          <div className="rounded-card border border-border p-4">
            <GroupHeading title="Icon" description="Any image, cropped square to 64×64." />
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-card border border-border-soft bg-sidebar p-3">
                {iconDraft ? (
                  <img
                    src={iconUrl(iconDraft)}
                    alt="New server icon"
                    width={96}
                    height={96}
                    draggable={false}
                    style={{ imageRendering: 'pixelated', width: 96, height: 96 }}
                    className="rounded-btn"
                  />
                ) : (
                  <ServerIcon serverId={server.id} size={96} />
                )}
              </div>
              <p className="text-xs text-faint">
                {iconDraft ? 'Not saved yet' : savedIcon ? 'Current icon' : 'Default icon'}
              </p>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => void chooseIcon(e)}
              />
              <div className="flex flex-wrap justify-center gap-2">
                <Button size="sm" disabled={iconBusy} onClick={() => fileRef.current?.click()}>
                  Choose image…
                </Button>
                {iconDraft && (
                  <>
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={iconBusy}
                      onClick={() => void saveIcon(iconDraft)}
                    >
                      {iconBusy ? 'Saving…' : 'Save'}
                    </Button>
                    <Button size="sm" disabled={iconBusy} onClick={() => setIconDraft(null)}>
                      Discard
                    </Button>
                  </>
                )}
                {!iconDraft && savedIcon && (
                  <Button
                    size="sm"
                    className="text-danger"
                    disabled={iconBusy}
                    onClick={() => void saveIcon(null)}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-card border border-border p-4">
            <GroupHeading
              title="Message of the day"
              description="Shown under the server name. Use the buttons to add colors and styles."
            />
            {loadError ? (
              <ErrorText>{loadError}</ErrorText>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                  <div role="group" aria-label="Colors" className="grid grid-cols-8 gap-1.5">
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
                        className="h-6 w-6 rounded-sm border border-border-strong transition hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
                      />
                    ))}
                  </div>
                  <div role="group" aria-label="Styles" className="flex flex-wrap gap-1.5">
                    {MC_FORMATS.map(({ code, label }) => (
                      <Button
                        key={code}
                        size="sm"
                        title={label}
                        aria-label={`Style: ${label}`}
                        disabled={!loaded}
                        onMouseDown={keepFocus}
                        onClick={() => apply(code)}
                        className={`${code === 'r' ? '' : 'w-8 px-0 font-mono'} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}
                      >
                        <span className={FORMAT_STYLES[code].className}>
                          {FORMAT_STYLES[code].text}
                        </span>
                      </Button>
                    ))}
                  </div>
                </div>

                {([0, 1] as const).map((line) => {
                  const length = visibleLength(lines[line])
                  const long = length > MOTD_LINE_LIMIT
                  return (
                    <Field
                      key={line}
                      label={`Line ${line + 1}`}
                      hint={
                        <span className={long ? 'text-warn' : ''}>
                          {length}/{MOTD_LINE_LIMIT}
                          {long && ', long lines are cut off in the game'}
                        </span>
                      }
                    >
                      <input
                        ref={inputs[line]}
                        aria-label={`Line ${line + 1}`}
                        className={`${inputClass} font-mono`}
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
                    </Field>
                  )
                })}

                <div className="flex justify-end gap-2">
                  <Button
                    disabled={!dirty || motdBusy}
                    onClick={() => {
                      if (!saved) return
                      setLines(saved)
                      caret.current = null
                    }}
                  >
                    Discard
                  </Button>
                  <Button
                    variant="primary"
                    disabled={!dirty || motdBusy}
                    onClick={() => void saveMotd()}
                  >
                    {motdBusy ? 'Saving…' : 'Save changes'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { OnlinePlayers, ServerView, StatsPoint } from '../../../shared/types'
import { api, errorMessage } from '../lib/api'
import { DIMENSION_LABEL, dimensionOf, formatSession } from '../lib/format'
import { needsPlayerSearch, playerHistory } from '../lib/vitals'
import { SearchIcon } from './icons'
import { Sparkline } from './Sparkline'
import { Badge, Button, Card } from './ui'

const CONFIRM_MS = 4000
const AVATAR_COLORS = ['#f0a35e', '#8fb8f5', '#a5d67c', '#e79ac0', '#8ad4c8', '#d9c46a']

/** A letter on a colour that stays the same for a name; skins would mean asking a website. */
function Avatar({ name }: { name: string }) {
  let sum = 0
  for (const char of name) sum = (sum * 31 + char.charCodeAt(0)) % 997
  return (
    <span
      aria-hidden="true"
      style={{ background: AVATAR_COLORS[sum % AVATAR_COLORS.length] }}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-[13px] font-semibold uppercase text-[#15161b]"
    >
      {name[0]}
    </span>
  )
}

/** Who is online right now, with how long they've played and a quick kick. */
export function OnlinePlayersCard({
  server,
  points,
  maxPlayers
}: {
  server: ServerView
  /** The last hour of readings, for the chart of how many were on. */
  points: StatsPoint[]
  maxPlayers: number | null
}) {
  const [lists, setLists] = useState<OnlinePlayers | null>(null)
  const [query, setQuery] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const running = server.status === 'running'

  const requestIdRef = useRef(0)
  const refresh = useCallback(() => {
    const requestId = ++requestIdRef.current
    api
      .getPlayers(server.id)
      .then((result) => {
        if (requestId === requestIdRef.current) setLists(result)
      })
      .catch(() => {})
  }, [server.id])

  useEffect(() => refresh(), [refresh, server.status])
  useEffect(
    () =>
      api.on('players:changed', (event) => {
        if (event.serverId === server.id) refresh()
      }),
    [server.id, refresh]
  )

  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [running])

  useEffect(() => {
    if (!confirming) return
    const timer = setTimeout(() => setConfirming(null), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [confirming])

  async function kick(name: string) {
    if (confirming !== name) {
      setConfirming(name)
      return
    }
    setConfirming(null)
    setBusy(true)
    setError(null)
    try {
      setLists(await api.kickPlayer(server.id, name))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const online = running ? (lists?.online ?? []) : []
  const searchable = needsPlayerSearch(online.length)
  // A search left over from a fuller server must not hide the few who are still on.
  const needle = searchable ? query.trim().toLowerCase() : ''
  const shown = needle ? online.filter((n) => n.toLowerCase().includes(needle)) : online
  const history = running ? playerHistory(points, maxPlayers) : null
  const isOp = (name: string) =>
    lists?.ops.some((op) => op.toLowerCase() === name.toLowerCase()) ?? false

  return (
    <Card
      title="Players"
      actions={
        <span className="text-[13px] leading-5 text-muted">
          {online.length} of {maxPlayers ?? '?'}
        </span>
      }
    >
      <>
        {history && (
          <Sparkline
            className="-mt-1 mb-2.5 h-7"
            values={history.values}
            max={history.max}
            format={(v) => `${Math.round(v)} online`}
            label="Players online over the last hour"
          />
        )}
        {searchable && (
          <label className="mb-2 flex h-8 items-center gap-2 rounded-btn border border-border-strong bg-inset px-2.5 transition-colors focus-within:border-mark">
            <SearchIcon className="h-4 w-4 shrink-0 text-muted" />
            <input
              className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-muted"
              placeholder="Search players"
              aria-label="Search players"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        )}
        {error && (
          <p role="alert" className="mb-2 text-[13px] text-danger">
            {error}
          </p>
        )}
        {shown.length === 0 ? (
          <p className="text-[13px] text-muted">
            {online.length === 0 ? 'No one is online.' : 'No players match your search.'}
          </p>
        ) : (
          <ul className="-my-1.5 max-h-[320px] overflow-auto">
            {shown.map((name) => {
              const since = lists?.onlineSince[name]
              const dimensionId = lists?.dimensions[name]
              const dimension = dimensionOf(dimensionId)
              const where = dimension ? DIMENSION_LABEL[dimension] : dimensionId
              const session = since === undefined ? undefined : formatSession(now - since)
              return (
                <li key={name} className="flex items-center gap-2.5 py-1.5">
                  <Avatar name={name} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span title={name} className="truncate text-text">
                        {name}
                      </span>
                      {isOp(name) && (
                        <span title="Operator" className="flex shrink-0">
                          <Badge>Op</Badge>
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {[where, session].filter(Boolean).join(', ') || '—'}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant={confirming === name ? 'danger-solid' : 'secondary'}
                    aria-label={confirming === name ? `Confirm kicking ${name}` : `Kick ${name}`}
                    disabled={busy}
                    onClick={() => void kick(name)}
                  >
                    {confirming === name ? 'Kick?' : 'Kick'}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </>
    </Card>
  )
}

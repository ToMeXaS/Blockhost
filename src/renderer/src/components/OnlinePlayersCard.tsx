import { useCallback, useEffect, useRef, useState } from 'react'
import type { OnlinePlayers, ServerView } from '../../../shared/types'
import { api, errorMessage } from '../lib/api'
import { DIMENSION_LABEL, dimensionOf, formatSession } from '../lib/format'
import { needsPlayerSearch } from '../lib/overviewTiles'
import { SearchIcon } from './icons'
import { Avatar, Button, Card } from './ui'

const CONFIRM_MS = 4000

/** Who is online right now, with how long they've played and a quick kick. */
export function OnlinePlayersCard({
  server,
  maxPlayers,
  className = ''
}: {
  server: ServerView
  maxPlayers?: number | null
  className?: string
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
  const isOp = (name: string) =>
    lists?.ops.some((op) => op.toLowerCase() === name.toLowerCase()) ?? false

  if (!running)
    return (
      <Card title="Online players">
        <p className="text-sm text-faint">Start the server to see who’s online.</p>
      </Card>
    )

  return (
    <section className={`flex min-h-0 flex-col overflow-hidden rounded-card bg-panel ${className}`}>
      <div className="space-y-3 px-5 pb-3 pt-5">
        <h2 className="text-[15px] font-semibold text-text">
          Online players{' '}
          <span className="font-normal text-muted">
            · {online.length}
            {maxPlayers != null ? `/${maxPlayers}` : ''}
          </span>
        </h2>
        {searchable && (
          <label className="flex h-9 items-center gap-2 rounded-btn border border-border-strong bg-sidebar px-3 transition-colors focus-within:border-accent">
            <SearchIcon className="h-4 w-4 shrink-0 text-faint" />
            <input
              className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-faint"
              placeholder="Search players"
              aria-label="Search players"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        )}
      </div>

      {error && (
        <p className="mx-5 mb-2 rounded-btn border border-bad-border bg-bad-bg px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-auto px-5 pb-4">
        {shown.length === 0 ? (
          <p className="text-sm text-faint">
            {online.length === 0 ? 'No one online.' : 'No players match your search.'}
          </p>
        ) : (
          <ul className="divide-y divide-border-soft">
            {shown.map((name) => {
              const since = lists?.onlineSince[name]
              const dimensionId = lists?.dimensions[name]
              const dimension = dimensionOf(dimensionId)
              const where = dimension ? DIMENSION_LABEL[dimension] : dimensionId
              const session = since === undefined ? undefined : formatSession(now - since)
              return (
                <li key={name} className="flex items-center gap-3 py-2">
                  <Avatar name={name} size={30} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm">
                      <span title={name} className="truncate font-medium text-text">
                        {name}
                      </span>
                      {isOp(name) && (
                        <span title="Operator" className="shrink-0 text-xs text-warn">
                          Op
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {[where, session].filter(Boolean).join(' · ') || '—'}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant={confirming === name ? 'danger' : 'secondary'}
                    aria-label={confirming === name ? `Confirm kicking ${name}` : `Kick ${name}`}
                    disabled={busy}
                    onClick={() => void kick(name)}
                  >
                    {confirming === name ? 'Confirm' : 'Kick'}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}

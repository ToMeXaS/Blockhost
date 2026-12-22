import { useCallback, useEffect, useRef, useState } from 'react'
import type { OnlinePlayers, ServerView } from '../../../shared/types'
import { api, errorMessage } from '../lib/api'
import { DIMENSION_LABEL, dimensionOf, formatSession } from '../lib/format'
import { needsPlayerSearch } from '../lib/overviewTiles'
import { SearchIcon } from './icons'
import { Card } from './ui'

const CONFIRM_MS = 4000
/** Top of its column, level with the console, so it needs no rule above it. */
const FIRST_CARD = 'border-t-0 !pt-0'

/** Who is online right now, with how long they've played and a quick kick. */
export function OnlinePlayersCard({ server }: { server: ServerView }) {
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

  return (
    <Card title="Players" className={FIRST_CARD}>
      {!running ? (
        <p className="text-[13px] text-muted">
          {server.status === 'starting'
            ? 'The server is starting.'
            : 'Start the server to see who’s online.'}
        </p>
      ) : (
        <>
          {searchable && (
            <label className="mb-2 flex h-8 items-center gap-2 rounded-btn border border-border-strong bg-sidebar px-2.5 transition-colors focus-within:border-mark">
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
            <ul className="-my-1 max-h-[300px] overflow-auto">
              {shown.map((name) => {
                const since = lists?.onlineSince[name]
                const dimensionId = lists?.dimensions[name]
                const dimension = dimensionOf(dimensionId)
                const where = dimension ? DIMENSION_LABEL[dimension] : dimensionId
                const session = since === undefined ? undefined : formatSession(now - since)
                return (
                  <li key={name} className="flex items-center gap-2 py-1 text-[13px]">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span title={name} className="truncate text-text">
                          {name}
                        </span>
                        {isOp(name) && (
                          <span title="Operator" className="shrink-0 text-xs text-muted">
                            Op
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-xs text-muted">
                        {[where, session].filter(Boolean).join(', ') || '—'}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={confirming === name ? `Confirm kicking ${name}` : `Kick ${name}`}
                      disabled={busy}
                      onClick={() => void kick(name)}
                      className={`h-7 shrink-0 rounded-btn px-2 font-medium transition-colors focus-visible:-outline-offset-2 disabled:opacity-50 ${
                        confirming === name
                          ? 'bg-stop-bg text-white hover:bg-stop-hover'
                          : 'text-muted hover:bg-panel-2 hover:text-text'
                      }`}
                    >
                      {confirming === name ? 'Kick?' : 'Kick'}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}

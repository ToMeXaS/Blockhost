import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { ServerView } from '../../../shared/types'
import { api, errorMessage } from '../lib/api'
import { countIssues } from '../lib/dashboard'
import { matchesFilter, parseLogLevel, type LogFilter, type ParsedLine } from '../lib/logLevel'
import { LogLine } from './LogLine'
import { Button, TextLink } from './ui'

interface Line extends ParsedLine {
  id: number
  text: string
}

const MAX_LINES = 5000
const MAX_HISTORY = 50

/** Sent commands per server, kept for the app session. */
const histories = new Map<string, string[]>()

function historyFor(serverId: string): string[] {
  let history = histories.get(serverId)
  if (!history) {
    history = []
    histories.set(serverId, history)
  }
  return history
}

const FILTERS: { value: LogFilter; label: string }[] = [
  { value: 'all', label: 'Everything' },
  { value: 'warnings', label: 'Warnings' },
  { value: 'chat', label: 'Chat' }
]

/** The live console: filter tabs, scrolling output and a command line. */
export function ConsolePanel({
  server,
  className = '',
  onOpenFull
}: {
  server: ServerView
  className?: string
  onOpenFull?: () => void
}) {
  const [lines, setLines] = useState<Line[]>([])
  const [filter, setFilter] = useState<LogFilter>('all')
  const [command, setCommand] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [atBottom, setAtBottom] = useState(true)
  const nextId = useRef(0)
  const historyIndex = useRef(-1)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)

  useEffect(() => {
    historyIndex.current = -1
    setCommand('')
  }, [server.id])

  useEffect(() => {
    // Events that arrive before the backfill are already contained in it, so they are dropped.
    let ready = false
    const toLines = (texts: string[]): Line[] =>
      texts.map((text) => ({ id: nextId.current++, text, ...parseLogLevel(text) }))
    const off = api.on('server:log', (event) => {
      if (!ready || event.serverId !== server.id) return
      setLines((prev) => {
        const next = prev.concat(toLines(event.lines))
        return next.length > MAX_LINES ? next.slice(-MAX_LINES) : next
      })
    })
    api
      .getLog(server.id)
      .then((log) => setLines(toLines(log)))
      .catch(() => {})
      .finally(() => {
        ready = true
      })
    return off
  }, [server.id])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [lines, filter])

  // A resized window rewraps the lines, which would otherwise leave the newest ones out of view.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      if (stickToBottom.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  function onScroll() {
    const el = scrollRef.current
    if (!el) return
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40
    stickToBottom.current = bottom
    setAtBottom(bottom)
  }

  function jumpToLatest() {
    const el = scrollRef.current
    if (!el) return
    // onScroll re-enables sticking to the bottom once the animation arrives there.
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  const canSend = server.status === 'running' || server.status === 'starting'

  async function send() {
    const cmd = command.trim().replace(/^\//, '')
    if (!cmd) return
    setError(null)
    try {
      await api.sendCommand(server.id, cmd)
      const history = historyFor(server.id)
      history.push(cmd)
      if (history.length > MAX_HISTORY) history.shift()
      historyIndex.current = -1
      setCommand('')
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      void send()
      return
    }
    const h = historyFor(server.id)
    if (h.length === 0) return
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      historyIndex.current =
        historyIndex.current < 0 ? h.length - 1 : Math.max(0, historyIndex.current - 1)
      setCommand(h[historyIndex.current]!)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (historyIndex.current < 0) return
      historyIndex.current += 1
      if (historyIndex.current >= h.length) {
        historyIndex.current = -1
        setCommand('')
      } else {
        setCommand(h[historyIndex.current]!)
      }
    }
  }

  const shown = filter === 'all' ? lines : lines.filter((l) => matchesFilter(l.level, filter))

  const issues = countIssues(lines)
  const issueCount = issues.errors + issues.warnings
  const issueText = [
    issues.errors > 0 && `${issues.errors} ${issues.errors === 1 ? 'error' : 'errors'}`,
    issues.warnings > 0 && `${issues.warnings} ${issues.warnings === 1 ? 'warning' : 'warnings'}`
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <section
      aria-label="Console"
      className={`flex min-h-0 flex-col overflow-hidden rounded-card bg-console ${className}`}
    >
      <div className="flex shrink-0 items-center gap-3 px-4 pb-1.5 pt-2.5">
        <h2 className="text-[15px] font-semibold text-text">Console</h2>
        <div role="group" aria-label="Filter console" className="flex flex-1 gap-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={f.value === filter}
              title={f.value === 'warnings' && issueText ? `${issueText} in this run` : undefined}
              onClick={() => setFilter(f.value)}
              className={`flex items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-[13px] font-medium transition-colors ${
                f.value === filter ? 'bg-panel text-text' : 'text-muted hover:text-text'
              }`}
            >
              {f.label}
              {f.value === 'warnings' && issueCount > 0 && (
                <span className={`font-medium ${issues.errors > 0 ? 'text-danger' : 'text-warn'}`}>
                  {issueCount}
                </span>
              )}
            </button>
          ))}
        </div>
        {onOpenFull && <TextLink onClick={onOpenFull}>Open full console</TextLink>}
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="absolute inset-0 overflow-auto px-4 pb-2.5 pt-1 font-mono text-[13px] leading-[21px]"
        >
          {lines.length === 0 ? (
            <div className="font-sans text-sm text-muted">
              {canSend ? 'Waiting for output…' : 'Start the server to see its console here.'}
            </div>
          ) : shown.length === 0 ? (
            <div className="font-sans text-sm text-muted">No lines match this filter.</div>
          ) : (
            shown.map((line) => (
              <LogLine key={line.id} text={line.text} level={line.level} tagEnd={line.tagEnd} />
            ))
          )}
        </div>
        {!atBottom && (
          <Button size="sm" className="absolute bottom-3 right-4" onClick={jumpToLatest}>
            Jump to latest
          </Button>
        )}
      </div>

      {error && (
        <p className="mx-2 mb-2 rounded-btn bg-bad-bg px-3 py-2 text-sm text-danger">{error}</p>
      )}

      <div className="mx-2 mb-2 flex shrink-0 items-center gap-2 rounded-md bg-panel p-2 pl-3 outline-2 -outline-offset-2 outline-transparent focus-within:outline-mark">
        <input
          className="h-7 min-w-0 flex-1 bg-transparent font-mono text-[13px] text-text outline-none placeholder:text-muted"
          placeholder={
            canSend ? 'Type a command, for example: say Hello' : 'Start the server to send commands'
          }
          aria-label="Console command"
          disabled={!canSend}
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <Button size="sm" disabled={!canSend || !command.trim()} onClick={() => void send()}>
          Send
        </Button>
      </div>
    </section>
  )
}

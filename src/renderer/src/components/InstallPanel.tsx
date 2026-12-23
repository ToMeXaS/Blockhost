import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { InstallState, InstallStep, ServerType } from '../../../shared/types'
import { api } from '../lib/api'
import { CheckIcon, ChevronDownIcon, CloseIcon } from './icons'
import { Card } from './ui'

export type PanelState = 'running' | 'done' | 'error'

const ORDER: InstallStep[] = ['java', 'server', 'installer', 'config', 'done']

const STEP_LABELS: { step: InstallStep; label: string }[] = [
  { step: 'java', label: 'Get Java' },
  { step: 'server', label: 'Download the server' },
  { step: 'installer', label: 'Set up mods, which can take a few minutes' },
  { step: 'config', label: 'Write the settings files' }
]

/** Only these run an installer of their own; for the rest its messages belong to the download. */
const hasInstaller = (type: ServerType): boolean => type === 'forge' || type === 'neoforge'

interface Props {
  serverId: string
  type: ServerType
  initialState: InstallState
  actions?: (state: PanelState) => ReactNode
}

export function InstallPanel({ serverId, type, initialState, actions }: Props) {
  const [lines, setLines] = useState<string[]>([])
  const [step, setStep] = useState<InstallStep | null>(null)
  const [percent, setPercent] = useState<number | undefined>(undefined)
  const [state, setState] = useState<PanelState>(
    initialState === 'failed' ? 'error' : initialState === 'ready' ? 'done' : 'running'
  )
  const [showLog, setShowLog] = useState(initialState === 'failed')
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Events that arrive before the backfill are already contained in it, so they are dropped.
    let ready = false
    const off = api.on('install:progress', (event) => {
      if (!ready || event.serverId !== serverId) return
      if (event.message) setLines((prev) => [...prev.slice(-999), event.message])
      if (event.step === 'error') {
        setState('error')
        setShowLog(true)
        return
      }
      if (event.step === 'done') {
        setState('done')
        setStep('done')
        return
      }
      setState('running')
      setStep(event.step === 'installer' && !hasInstaller(type) ? 'server' : event.step)
      setPercent(event.percent)
    })
    api
      .getInstallLog(serverId)
      .then((log) => setLines(log))
      .catch(() => {})
      .finally(() => {
        ready = true
      })
    return off
  }, [serverId, type])

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines, showLog])

  const steps = STEP_LABELS.filter((s) => s.step !== 'installer' || hasInstaller(type))
  const current = step ? ORDER.indexOf(step) : -1

  return (
    <Card className="max-w-[760px]">
      <div className="space-y-4">
        <h2 className="text-[15px] font-semibold">
          {state === 'done'
            ? 'Ready to start'
            : state === 'error'
              ? 'The install didn’t finish'
              : 'Setting up your server'}
        </h2>
        <ol className="space-y-2.5">
          {steps.map((s) => {
            const at = ORDER.indexOf(s.step)
            const done = state === 'done' || current > at
            const active = state === 'running' && current === at
            const failed = state === 'error' && current === at
            return (
              <li key={s.step} className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-sm ${
                    done ? 'bg-ok-bg text-ok-text' : failed ? 'bg-bad-bg text-danger' : 'bg-raise'
                  }`}
                >
                  {done ? (
                    <CheckIcon className="h-3.5 w-3.5" />
                  ) : failed ? (
                    <CloseIcon className="h-3.5 w-3.5" />
                  ) : (
                    active && <span className="h-2 w-2 animate-pulse bg-mark" />
                  )}
                </span>
                <span className={active || done ? 'text-text' : 'text-muted'}>{s.label}</span>
                {active && percent !== undefined && (
                  <>
                    <span className="h-2 flex-1 overflow-hidden rounded-sm bg-inset">
                      <span className="block h-full bg-mark" style={{ width: `${percent}%` }} />
                    </span>
                    <span className="w-9 text-right text-[13px] text-muted">{percent}%</span>
                  </>
                )}
              </li>
            )
          })}
        </ol>

        {state === 'error' && (
          <p className="text-danger">The last lines under Details usually say why.</p>
        )}

        {actions && <div className="flex gap-2 empty:hidden">{actions(state)}</div>}

        <div className="border-t border-border pt-3">
          <button
            type="button"
            aria-expanded={showLog}
            className="flex items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-text"
            onClick={() => setShowLog(!showLog)}
          >
            <ChevronDownIcon
              className={`h-4 w-4 transition-transform ${showLog ? '' : '-rotate-90'}`}
            />
            Details
          </button>
          {showLog && (
            <div
              ref={logRef}
              className="mt-2 h-56 overflow-auto rounded-btn bg-console p-3 font-mono text-xs leading-5 text-text-2"
            >
              {lines.map((line, i) => (
                <div key={i} className="whitespace-pre-wrap break-all">
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Card>
  )
}

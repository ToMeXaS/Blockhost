import { useMemo, useState } from 'react'
import type { ServerView } from '../../../shared/types'
import type { ServerStats } from '../hooks/useServerStats'
import { usageMax, usageValues, type UsageMetric } from '../lib/dashboard'
import { downsample, MAX_TPS } from '../lib/stats'
import { tpsVerdict, vitals } from '../lib/vitals'
import { Sparkline } from './Sparkline'
import { Card, StatusMark } from './ui'
import { UsageDetail, type UsageView } from './UsageDetail'

/** One point per minute: enough for a small chart. */
const SLOTS = 60
const VERDICT_MARK = { ok: 'bg-ok-text', warn: 'bg-warn', bad: 'bg-off' } as const

/** How the server is doing: a verdict, the numbers behind it, and a bigger chart on request. */
export function PerformancePanel({ server, stats }: { server: ServerView; stats: ServerStats }) {
  const [picked, setPicked] = useState<UsageView | null>(null)
  const { points, tpsSupported } = stats
  // Game speed can be open on one run and not be reported on the next.
  const view = picked === 'tps' && !tpsSupported ? null : picked
  const end = points.at(-1)?.at ?? 0
  const data = useMemo(
    () => downsample(points, server.ramMb, end, SLOTS),
    [points, server.ramMb, end]
  )
  const verdict = tpsSupported ? tpsVerdict(points) : null
  const format: Record<UsageMetric, (value: number) => string> = {
    cpu: (v) => `${Math.round(v)} %`,
    ram: (v) => `${((v / 100) * (server.ramMb / 1024)).toFixed(1)} GB`,
    tps: (v) => `${v.toFixed(1)} of ${MAX_TPS} TPS`
  }

  return (
    <Card
      title="Performance"
      actions={
        verdict && (
          <span className="flex items-center gap-[7px] text-[13px] leading-5 text-text">
            <StatusMark className={VERDICT_MARK[verdict.tone]} />
            {verdict.text}
          </span>
        )
      }
    >
      <div className="-mx-2 -mb-1.5 -mt-1.5 grid auto-cols-fr grid-flow-col gap-1.5">
        {vitals({ ramMb: server.ramMb, tpsSupported, latest: points.at(-1) }).map((vital) => {
          const open = view === vital.id
          return (
            <button
              key={vital.id}
              type="button"
              aria-expanded={open}
              aria-label={`${vital.label}, ${vital.value}${vital.unit}. ${open ? 'Hide' : 'Show'} the last hour in detail`}
              title={open ? 'Hide details' : 'Show the last hour in detail'}
              onClick={() => setPicked(open ? null : vital.id)}
              className={`min-w-0 rounded-btn px-2 py-1.5 text-left transition-colors focus-visible:-outline-offset-2 ${
                open ? 'bg-panel-2' : 'hover:bg-panel-2'
              }`}
            >
              <span className="block text-[13px] leading-[18px] text-muted">{vital.label}</span>
              <span className="block truncate text-[22px] font-semibold leading-7 text-text">
                {vital.value}
                <span className="text-sm font-normal text-muted">{vital.unit}</span>
              </span>
              <Sparkline
                className="mt-1.5 h-10"
                values={usageValues(data, vital.id)}
                max={usageMax(vital.id)}
                format={format[vital.id]}
                label={`${vital.label} over the last hour`}
              />
            </button>
          )
        })}
      </div>
      {view !== null && (
        <UsageDetail server={server} stats={stats} view={view} onView={setPicked} />
      )}
    </Card>
  )
}

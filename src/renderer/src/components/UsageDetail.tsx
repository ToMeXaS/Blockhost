import { useMemo, useState, type MouseEvent } from 'react'
import type { ServerView } from '../../../shared/types'
import type { ServerStats } from '../hooks/useServerStats'
import {
  chartSegments,
  smoothPath,
  usageMax,
  usageTooltip,
  usageValues,
  type UsageMetric
} from '../lib/dashboard'
import { downsample, hasLine } from '../lib/stats'
import { PerformanceChart, PerformanceLegend } from './PerformanceChart'
import { Segmented } from './ui'

const WIDTH = 600
const HEIGHT = 220
const BOX = { width: WIDTH, top: 12, bottom: HEIGHT - 6 }

const METRIC_LABELS: Record<UsageMetric, string> = {
  cpu: 'Processor',
  ram: 'Memory',
  tps: 'Game speed'
}

function MetricChart({
  values,
  metric,
  allocatedMb
}: {
  values: (number | null)[]
  metric: UsageMetric
  allocatedMb: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  const max = usageMax(metric)
  const segments = chartSegments(values, max, BOX)
  const last = Math.max(1, values.length - 1)
  const ticks = [0.2, 0.4, 0.6, 0.8, 1].map((r) => Math.round(r * max))
  const yOf = (v: number) =>
    BOX.bottom - (Math.min(max, Math.max(0, v)) / max) * (BOX.bottom - BOX.top)

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    setHover(Math.max(0, Math.min(last, Math.round(((e.clientX - rect.left) / rect.width) * last))))
  }

  const value = hover === null ? null : (values[hover] ?? null)
  const x = hover === null ? 0 : (hover / last) * WIDTH
  const tip = usageTooltip(metric, value, allocatedMb)

  return (
    <div className="flex h-full gap-3">
      <div className="relative w-8 shrink-0 text-xs text-muted">
        {ticks.map((t) => (
          <span
            key={t}
            className="absolute right-0 -translate-y-1/2"
            style={{ top: `${(yOf(t) / HEIGHT) * 100}%` }}
          >
            {t}
          </span>
        ))}
      </div>
      <div className="relative min-h-0 flex-1">
        <svg
          role="img"
          aria-label={`${METRIC_LABELS[metric]} over the last hour`}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="absolute inset-0 block h-full w-full"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <line
              key={t}
              x1={0}
              x2={WIDTH}
              y1={yOf(t)}
              y2={yOf(t)}
              stroke="var(--color-border)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {segments.map((pts, i) => {
            const line = smoothPath(pts)
            const area = `${line} L${pts.at(-1)!.x} ${BOX.bottom} L${pts[0]!.x} ${BOX.bottom} Z`
            return (
              <g key={i}>
                <path d={area} fill="var(--color-mark)" fillOpacity={0.12} />
                <path
                  d={line}
                  fill="none"
                  stroke="var(--color-mark)"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )
          })}
          {hover !== null && (
            <line
              x1={x}
              x2={x}
              y1={BOX.top}
              y2={BOX.bottom}
              stroke="var(--color-mark)"
              strokeDasharray="3 4"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {hover !== null && value !== null && (
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-mark"
            style={{ left: `${(x / WIDTH) * 100}%`, top: `${(yOf(value) / HEIGHT) * 100}%` }}
          />
        )}
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-0 min-w-[120px] whitespace-nowrap rounded-btn bg-raise-2 px-3 py-2 shadow-lg"
            style={{
              left: `${(x / WIDTH) * 100}%`,
              transform: x > WIDTH / 2 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)'
            }}
          >
            <div className="text-xs text-muted">{tip.title}</div>
            <div className="text-lg font-semibold text-text">{tip.value}</div>
            {tip.detail && <div className="text-xs text-muted">{tip.detail}</div>}
          </div>
        )}
      </div>
    </div>
  )
}

export type UsageView = UsageMetric | 'all'

/** The last hour in detail: one metric with a scale, or all of them together. */
export function UsageDetail({
  server,
  stats,
  view,
  onView
}: {
  server: ServerView
  stats: ServerStats
  view: UsageView
  onView: (view: UsageView) => void
}) {
  const end = stats.points.at(-1)?.at ?? 0
  const data = useMemo(
    () => downsample(stats.points, server.ramMb, end),
    [stats.points, server.ramMb, end]
  )
  const options: { value: UsageView; label: string }[] = [
    { value: 'cpu', label: METRIC_LABELS.cpu },
    { value: 'ram', label: METRIC_LABELS.ram },
    ...(stats.tpsSupported ? [{ value: 'tps' as const, label: METRIC_LABELS.tps }] : []),
    { value: 'all', label: 'All' }
  ]

  return (
    <div className="mt-4 border-t border-border-soft pt-3.5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h3 className="text-[13px] font-medium text-text-2">The last hour</h3>
          {view === 'all' && <PerformanceLegend showTps={stats.tpsSupported} />}
        </div>
        <Segmented label="Show in the chart" options={options} value={view} onChange={onView} />
      </div>
      <div className="h-[216px]">
        {!hasLine(data) ? (
          <p className="text-sm text-muted">Collecting data…</p>
        ) : view === 'all' ? (
          <PerformanceChart
            points={stats.points}
            allocatedMb={server.ramMb}
            showTps={stats.tpsSupported}
          />
        ) : (
          <MetricChart values={usageValues(data, view)} metric={view} allocatedMb={server.ramMb} />
        )}
      </div>
    </div>
  )
}

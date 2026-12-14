import { useId, useMemo, useState, type MouseEvent } from 'react'
import type { ServerView } from '../../../shared/types'
import type { useServerStats } from '../hooks/useServerStats'
import {
  chartSegments,
  smoothPath,
  usageMax,
  usageTooltip,
  usageValues,
  type UsageMetric
} from '../lib/dashboard'
import { downsample } from '../lib/stats'
import { PerformanceChart, PerformanceLegend } from './PerformanceChart'

const WIDTH = 600
const HEIGHT = 220
const BOX = { width: WIDTH, top: 12, bottom: HEIGHT - 6 }

const METRIC_LABELS: Record<UsageMetric, string> = { cpu: 'CPU', ram: 'RAM', tps: 'TPS' }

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
  const fillId = `usage-fill-${useId().replace(/:/g, '')}`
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
    <div className="flex h-full min-h-[180px] gap-3">
      <div className="relative w-8 shrink-0 font-mono text-[11px] text-faint">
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
          <defs>
            <linearGradient
              id={fillId}
              gradientUnits="userSpaceOnUse"
              x1={0}
              x2={0}
              y1={BOX.top}
              y2={BOX.bottom}
            >
              <stop offset="0" stopColor="var(--color-accent)" stopOpacity="0.28" />
              <stop offset="1" stopColor="var(--color-accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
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
                <path d={area} fill={`url(#${fillId})`} />
                <path
                  d={line}
                  fill="none"
                  stroke="var(--color-accent)"
                  strokeWidth={2.5}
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
              stroke="var(--color-accent)"
              strokeDasharray="3 4"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {hover !== null && value !== null && (
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-accent"
            style={{ left: `${(x / WIDTH) * 100}%`, top: `${(yOf(value) / HEIGHT) * 100}%` }}
          />
        )}
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-0 min-w-[120px] whitespace-nowrap rounded-btn bg-panel-2 px-3 py-2 shadow-lg"
            style={{
              left: `${(x / WIDTH) * 100}%`,
              transform: x > WIDTH / 2 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)'
            }}
          >
            <div className="text-[11px] text-muted">{tip.title}</div>
            <div className="text-lg font-semibold text-text">{tip.value}</div>
            {tip.detail && <div className="font-mono text-[11px] text-faint">{tip.detail}</div>}
          </div>
        )}
      </div>
    </div>
  )
}

export function UsageCard({
  server,
  stats
}: {
  server: ServerView
  stats: ReturnType<typeof useServerStats>
}) {
  const [metric, setMetric] = useState<UsageMetric>('cpu')
  const [all, setAll] = useState(false)
  const running = server.status === 'running'
  const metrics: UsageMetric[] = stats.tpsSupported ? ['cpu', 'ram', 'tps'] : ['cpu', 'ram']
  const end = stats.points.at(-1)?.at ?? 0
  const data = useMemo(
    () => downsample(stats.points, server.ramMb, end),
    [stats.points, server.ramMb, end]
  )
  const shown = metrics.includes(metric) ? metric : 'cpu'

  return (
    <section className="flex min-h-[300px] flex-col rounded-card bg-panel p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="mr-2 text-[15px] font-semibold text-text">Usage</h2>
          {!all &&
            metrics.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={shown === m}
                onClick={() => setMetric(m)}
                className={`rounded-btn px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  shown === m ? 'bg-nav-active text-accent' : 'text-muted hover:text-text'
                }`}
              >
                {METRIC_LABELS[m]}
              </button>
            ))}
          {all && <PerformanceLegend showTps={stats.tpsSupported} />}
        </div>
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="text-[13px] font-medium text-link hover:underline"
        >
          {all ? 'Show one' : 'Show all'}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {!running ? (
          <p className="text-sm text-faint">
            {server.status === 'starting' ? 'Starting…' : 'Start the server to see usage'}
          </p>
        ) : stats.points.length < 2 ? (
          <p className="text-sm text-faint">Collecting data…</p>
        ) : all ? (
          <PerformanceChart
            points={stats.points}
            allocatedMb={server.ramMb}
            showTps={stats.tpsSupported}
          />
        ) : (
          <MetricChart
            values={usageValues(data, shown)}
            metric={shown}
            allocatedMb={server.ramMb}
          />
        )}
      </div>
    </section>
  )
}

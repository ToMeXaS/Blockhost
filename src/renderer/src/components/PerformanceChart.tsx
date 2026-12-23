import { useMemo, useState, type MouseEvent } from 'react'
import type { StatsPoint } from '../../../shared/types'
import { formatUptime } from '../lib/format'
import { downsample, MAX_TPS, polylineSegments } from '../lib/stats'

const WIDTH = 600
const HEIGHT = 200
const TOP = 10
const BOTTOM = 190

const pctY = (v: number): number => BOTTOM - (Math.min(100, Math.max(0, v)) / 100) * (BOTTOM - TOP)
const tpsY = (v: number): number => pctY((v / MAX_TPS) * 100)

const AXIS_LABELS = ['60 min ago', '45', '30', '15', 'now']

const LINE = {
  fill: 'none',
  strokeLinejoin: 'round',
  vectorEffect: 'non-scaling-stroke'
} as const

export function PerformanceLegend({ showTps }: { showTps: boolean }) {
  return (
    <div className="flex items-center gap-4 text-xs text-muted">
      <span className="flex items-center gap-1.5">
        <span className="h-[3px] w-2.5 rounded-sm bg-mark" />
        Processor %
      </span>
      <span className="flex items-center gap-1.5">
        <span className="h-[3px] w-2.5 rounded-sm bg-text-2" />
        Memory %
      </span>
      {showTps && (
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 border-t-2 border-dashed border-faint" />
          Game speed
        </span>
      )}
    </div>
  )
}

interface Props {
  points: StatsPoint[]
  allocatedMb: number
  showTps: boolean
}

export function PerformanceChart({ points, allocatedMb, showTps }: Props) {
  const end = points.at(-1)?.at ?? 0
  const data = useMemo(() => downsample(points, allocatedMb, end), [points, allocatedMb, end])
  const [hover, setHover] = useState<number | null>(null)

  if (points.length < 2) {
    return <p className="text-sm text-faint">Collecting data…</p>
  }

  const last = data.length - 1
  const index = hover === null ? null : Math.max(0, Math.min(last, hover))
  const point = index === null ? null : data[index]
  const x = index === null ? 0 : (index / last) * WIDTH

  const onMove = (e: MouseEvent<SVGSVGElement>): void => {
    const rect = e.currentTarget.getBoundingClientRect()
    setHover(Math.round(((e.clientX - rect.left) / rect.width) * last))
  }

  const pct = (v: number | null): string => (v === null ? '—' : `${Math.round(v)}%`)
  const gb = (v: number | null): string =>
    v === null ? '—' : `${((v / 100) * (allocatedMb / 1024)).toFixed(1)} GB`

  return (
    <div className="flex h-full min-h-[120px] flex-col">
      <div className="relative min-h-0 flex-1">
        <svg
          role="img"
          aria-label="CPU, memory and TPS over the last hour"
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="absolute inset-0 block h-full w-full"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          {[25, 50, 75].map((v) => (
            <line
              key={v}
              x1={0}
              x2={WIDTH}
              y1={pctY(v)}
              y2={pctY(v)}
              stroke="var(--color-border)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {polylineSegments(
            data.map((d) => d.mem),
            pctY,
            WIDTH
          ).map((pts, i) => (
            <polyline
              key={`mem${i}`}
              points={pts}
              stroke="var(--color-text-2)"
              strokeWidth={2}
              {...LINE}
            />
          ))}
          {polylineSegments(
            data.map((d) => d.cpu),
            pctY,
            WIDTH
          ).map((pts, i) => (
            <polyline
              key={`cpu${i}`}
              points={pts}
              stroke="var(--color-mark)"
              strokeWidth={2}
              {...LINE}
            />
          ))}
          {showTps &&
            polylineSegments(
              data.map((d) => d.tps),
              tpsY,
              WIDTH
            ).map((pts, i) => (
              <polyline
                key={`tps${i}`}
                points={pts}
                stroke="var(--color-faint)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                {...LINE}
              />
            ))}
          {point && (
            <line
              x1={x}
              x2={x}
              y1={TOP}
              y2={BOTTOM}
              stroke="var(--color-border-strong)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {point && (
          <div
            className="pointer-events-none absolute top-2 rounded-btn bg-raise-2 px-3 py-2 text-xs leading-5 text-text-2"
            style={{
              left: `${(x / WIDTH) * 100}%`,
              transform: x > WIDTH / 2 ? 'translateX(calc(-100% - 8px))' : 'translateX(8px)'
            }}
          >
            <div className="text-faint">{formatUptime(Date.now() - point.at)} ago</div>
            <div>Processor {pct(point.cpu)}</div>
            <div>Memory {gb(point.mem)}</div>
            {showTps && (
              <div>Game speed {point.tps === null ? '—' : `${point.tps.toFixed(1)} TPS`}</div>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 flex justify-between text-xs text-muted">
        {AXIS_LABELS.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </div>
  )
}

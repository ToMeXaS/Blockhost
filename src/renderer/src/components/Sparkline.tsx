import { useState, type MouseEvent } from 'react'
import { chartSegments } from '../lib/dashboard'

const WIDTH = 180
const HEIGHT = 44
const BOX = { width: WIDTH, top: 3, bottom: HEIGHT - 2 }

/** The last hour of one number as a line, oldest first. Pointing at it shows the value there. */
export function Sparkline({
  values,
  max,
  format,
  label,
  className = 'h-11'
}: {
  /** One value per slot of the hour; null where nothing was recorded. */
  values: (number | null)[]
  max: number
  format: (value: number) => string
  label: string
  /** Height class. */
  className?: string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const last = Math.max(1, values.length - 1)
  const value = hover === null ? null : values[hover]
  const minutesAgo = hover === null ? 0 : Math.round(((last - hover) / last) * 60)

  const onMove = (e: MouseEvent<HTMLSpanElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    setHover(Math.max(0, Math.min(last, Math.round(((e.clientX - rect.left) / rect.width) * last))))
  }

  return (
    <span
      className={`relative block ${className}`}
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
    >
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="block h-full w-full overflow-visible"
      >
        <line
          x1={0}
          x2={WIDTH}
          y1={HEIGHT - 0.5}
          y2={HEIGHT - 0.5}
          stroke="var(--color-border)"
          vectorEffect="non-scaling-stroke"
        />
        {chartSegments(values, max, BOX).map((points, i) => (
          <polyline
            key={i}
            points={points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
            fill="none"
            stroke="var(--color-mark)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {hover !== null && (
          <line
            x1={(hover / last) * WIDTH}
            x2={(hover / last) * WIDTH}
            y1={0}
            y2={HEIGHT}
            stroke="var(--color-muted)"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {hover !== null && value !== null && value !== undefined && (
        <span
          className={`pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-sm bg-raise-2 px-1.5 text-xs leading-5 text-text ${
            hover > last / 2 ? 'right-0' : 'left-0'
          }`}
        >
          {format(value)}, {minutesAgo === 0 ? 'now' : `${minutesAgo} min ago`}
        </span>
      )}
    </span>
  )
}

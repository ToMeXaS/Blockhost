import type { StatsPoint } from '../../../shared/types'
import type { UsageMetric } from '../lib/dashboard'
import { VITAL_BARS, VITAL_LEVELS, vitalBars, type OverviewTile } from '../lib/overviewTiles'

const SLOT = 4
const LEVEL = 3.4
const WIDTH = VITAL_BARS * SLOT - 1
const HEIGHT = VITAL_LEVELS * LEVEL

/** The last hour as bars that rise in whole steps, like stacked blocks. */
function Bars({ bars, selected }: { bars: (number | null)[]; selected: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className={`mt-1.5 block h-[34px] w-full ${selected ? 'fill-mark' : 'fill-idle'}`}
    >
      {bars.map((level, i) => {
        // Empty slots keep a stub, so a server that just started still shows the hour's scale.
        const height = level ? level * LEVEL : 1
        return (
          <rect
            key={i}
            x={i * SLOT}
            y={HEIGHT - height}
            width={SLOT - 1}
            height={height}
            className={level ? undefined : 'fill-idle'}
          />
        )
      })}
    </svg>
  )
}

/** The dashboard's key numbers with their last hour. CPU, RAM and TPS pick the usage chart. */
export function OverviewTiles({
  tiles,
  points,
  ramMb,
  maxPlayers,
  selected,
  onSelect
}: {
  tiles: OverviewTile[]
  /** The last hour of readings; null while the server is off, which hides the bars. */
  points: StatsPoint[] | null
  ramMb: number
  maxPlayers: number | null
  /** The metric in the usage chart, or null when it shows none or all of them. */
  selected: UsageMetric | null
  onSelect: (metric: UsageMetric) => void
}) {
  return (
    <div className="grid auto-cols-fr grid-flow-col divide-x divide-border overflow-hidden rounded-card border border-border bg-panel">
      {tiles.map(({ id, label, value, unit }) => {
        const on = selected === id
        const content = (
          <>
            <span className="block text-[13px] text-muted">{label}</span>
            <span className="block truncate text-[22px] font-semibold leading-7 text-text">
              {value}
              <span className="text-sm font-normal text-muted">{unit}</span>
            </span>
            {points && <Bars bars={vitalBars(points, id, { ramMb, maxPlayers })} selected={on} />}
          </>
        )
        const cell = `min-w-0 px-3.5 pt-2.5 text-left ${points ? '' : 'pb-2.5'}`
        if (id === 'players' || !points)
          return (
            <div key={id} className={cell}>
              {content}
            </div>
          )
        return (
          <button
            key={id}
            type="button"
            title={`Show ${label} in the usage chart`}
            aria-label={`${label} ${value}${unit}. Show in the usage chart`}
            aria-pressed={on}
            onClick={() => onSelect(id)}
            className={`${cell} transition-colors hover:bg-panel-2 focus-visible:-outline-offset-2 ${
              on ? 'shadow-[inset_0_2px_var(--color-mark)]' : ''
            }`}
          >
            {content}
          </button>
        )
      })}
    </div>
  )
}

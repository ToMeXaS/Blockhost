import type { UsageMetric } from '../lib/dashboard'
import type { OverviewTile } from '../lib/overviewTiles'

/** The dashboard's key numbers. CPU, RAM and TPS pick what the usage chart shows. */
export function OverviewTiles({
  tiles,
  selected,
  onSelect
}: {
  tiles: OverviewTile[]
  /** The metric in the usage chart, or null while there is no chart to steer. */
  selected: UsageMetric | null
  onSelect: (metric: UsageMetric) => void
}) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-4">
      {tiles.map(({ id, label, value }) => {
        const content = (
          <>
            <span className="block text-[13px] text-muted">{label}</span>
            <span className="mt-0.5 block truncate text-xl font-semibold tabular-nums text-text">
              {value}
            </span>
          </>
        )
        if (id === 'players' || selected === null)
          return (
            <div key={id} className="min-w-0 rounded-card bg-panel px-4 py-3">
              {content}
            </div>
          )
        return (
          <button
            key={id}
            type="button"
            title={`Show ${label} in the usage chart`}
            aria-label={`${label} ${value}. Show in the usage chart`}
            aria-pressed={selected === id}
            onClick={() => onSelect(id)}
            className={`min-w-0 rounded-card px-4 py-3 text-left transition-colors ${
              selected === id ? 'bg-nav-active' : 'bg-panel hover:bg-panel-2'
            }`}
          >
            {content}
          </button>
        )
      })}
    </div>
  )
}

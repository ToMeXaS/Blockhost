import { BLOCKS, type BlockId } from '../lib/blocks'

/** A pixel block. Sizes that are a multiple of 8 keep every pixel the same size. */
export function BlockTile({
  block,
  size,
  className = ''
}: {
  block: BlockId
  size: number
  className?: string
}) {
  const { shades, art } = BLOCKS[block]
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 8 8"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={`shrink-0 rounded-sm ${className}`}
    >
      {art.flatMap((row, y) =>
        [...row].map((digit, x) => (
          <rect
            key={`${x}-${y}`}
            x={x}
            y={y}
            width={1}
            height={1}
            fill={shades[Number(digit) - 1]}
          />
        ))
      )}
    </svg>
  )
}

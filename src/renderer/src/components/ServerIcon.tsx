import { useServerBlock } from '../hooks/useServerBlocks'
import { useServerIcon } from '../hooks/useServerIcon'
import { BlockTile } from './BlockTile'

/** A server's own icon, or the block that stands in for it. */
export function ServerIcon({
  serverId,
  size,
  className = ''
}: {
  serverId: string
  size: number
  className?: string
}) {
  const icon = useServerIcon(serverId)
  const block = useServerBlock(serverId)
  if (icon)
    return (
      <img
        src={icon}
        alt=""
        width={size}
        height={size}
        draggable={false}
        style={{ imageRendering: 'pixelated', width: size, height: size }}
        className={`shrink-0 rounded-sm ${className}`}
      />
    )
  if (icon === null && block) return <BlockTile block={block} size={size} className={className} />
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`block shrink-0 rounded-sm bg-panel-2 ${className}`}
    />
  )
}

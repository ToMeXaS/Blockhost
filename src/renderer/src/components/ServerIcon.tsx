import { useServerIcon } from '../hooks/useServerIcon'
import { Logo } from './icons'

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
  const radius = size <= 20 ? 'rounded-sm' : 'rounded-btn'
  if (icon) {
    return (
      <img
        src={icon}
        alt=""
        width={size}
        height={size}
        draggable={false}
        style={{ imageRendering: 'pixelated', width: size, height: size }}
        className={`shrink-0 ${radius} ${className}`}
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center bg-[#2f5d2c] ${radius} ${className}`}
    >
      <Logo style={{ width: size * 0.55, height: size * 0.55 }} />
    </span>
  )
}

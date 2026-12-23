import { useState } from 'react'

/** A plugin's or mod's picture, or its first letter when it has none. */
export function ProjectIcon({
  url,
  title,
  size
}: {
  url: string | null
  title: string
  size: number
}) {
  const [broken, setBroken] = useState(false)
  if (url && !broken)
    return (
      <img
        src={url}
        alt=""
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-btn bg-panel-2 object-cover"
        onError={() => setBroken(true)}
      />
    )
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      className="flex shrink-0 items-center justify-center rounded-btn bg-raise font-semibold text-text-2"
    >
      {title.trim()[0]?.toUpperCase()}
    </span>
  )
}

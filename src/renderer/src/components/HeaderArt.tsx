/** Blocky landscape behind the top of the server page. Drawn for Blockhost; decorative only. */
export function HeaderArt() {
  const hills = [
    { x: 0, w: 120, h: 70 },
    { x: 120, w: 80, h: 100 },
    { x: 200, w: 140, h: 60 },
    { x: 340, w: 100, h: 110 },
    { x: 440, w: 160, h: 80 },
    { x: 600, w: 90, h: 120 },
    { x: 690, w: 150, h: 70 },
    { x: 840, w: 120, h: 95 },
    { x: 960, w: 240, h: 65 }
  ]
  const trees = [70, 260, 520, 760, 1010]
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-[240px] overflow-hidden"
      style={{
        maskImage: 'linear-gradient(to bottom, black 35%, transparent)',
        WebkitMaskImage: 'linear-gradient(to bottom, black 35%, transparent)'
      }}
    >
      <svg
        viewBox="0 0 1200 240"
        preserveAspectRatio="xMidYMax slice"
        className="h-full w-full opacity-[0.22] blur-[1.5px]"
        shapeRendering="crispEdges"
      >
        <defs>
          <linearGradient id="ha-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2b4a8a" />
            <stop offset="1" stopColor="var(--color-bg)" />
          </linearGradient>
        </defs>
        <rect width="1200" height="240" fill="url(#ha-sky)" />
        <rect x="760" y="40" width="48" height="48" fill="#f2d16b" />
        {hills.map((h) => (
          <g key={h.x}>
            <rect x={h.x} y={240 - h.h} width={h.w} height={h.h} fill="#3c6b3a" />
            <rect x={h.x} y={240 - h.h} width={h.w} height={10} fill="#5f9e4f" />
          </g>
        ))}
        {trees.map((x) => {
          const ground = 240 - (hills.find((h) => x >= h.x && x < h.x + h.w)?.h ?? 70)
          return (
            <g key={x}>
              <rect x={x + 12} y={ground - 30} width={10} height={30} fill="#6b4a2b" />
              <rect x={x} y={ground - 62} width={34} height={34} fill="#2f5d2c" />
            </g>
          )
        })}
      </svg>
    </div>
  )
}

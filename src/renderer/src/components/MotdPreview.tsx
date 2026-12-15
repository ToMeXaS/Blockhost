import { parseMotd } from '../lib/motd'
import { ServerIcon } from './ServerIcon'

interface Props {
  /** Unsaved icon as a data URL; the saved icon is shown when null. */
  icon: string | null
  serverId: string
  name: string
  line1: string
  line2: string
  online: number
  max: number | null
}

const BAR_HEIGHTS = [4, 6, 8, 10]

function MotdLine({ line }: { line: string }) {
  return (
    <div className="h-5 overflow-hidden">
      {parseMotd(line).map((span, i) => (
        <span
          key={i}
          style={{
            color: span.color,
            fontWeight: span.bold ? 700 : 400,
            fontStyle: span.italic ? 'italic' : 'normal',
            textDecoration:
              [span.underline && 'underline', span.strike && 'line-through']
                .filter(Boolean)
                .join(' ') || 'none'
          }}
        >
          {span.text}
        </span>
      ))}
    </div>
  )
}

/** The server as it appears in Minecraft's multiplayer list. */
export function MotdPreview({ icon, serverId, name, line1, line2, online, max }: Props) {
  return (
    <div className="overflow-x-auto rounded-card border border-black/40 bg-[#0b0b0b] p-3">
      <div className="flex min-w-[520px] items-start gap-3">
        {icon ? (
          <img
            src={icon}
            alt=""
            width={64}
            height={64}
            draggable={false}
            style={{ imageRendering: 'pixelated', width: 64, height: 64 }}
            className="shrink-0 rounded-btn"
          />
        ) : (
          <ServerIcon serverId={serverId} size={64} />
        )}
        <div className="min-w-0 flex-1 whitespace-pre font-mono text-[15px] leading-5">
          <div className="flex items-center justify-between gap-4">
            <span className="truncate text-white">{name}</span>
            <span className="flex shrink-0 items-center gap-2">
              <span style={{ color: '#AAAAAA' }}>
                {online}/{max ?? '?'}
              </span>
              <span aria-hidden="true" className="flex items-end gap-px">
                {BAR_HEIGHTS.map((h) => (
                  <span key={h} className="w-[3px] bg-[#55FF55]" style={{ height: h }} />
                ))}
              </span>
            </span>
          </div>
          <MotdLine line={line1} />
          <MotdLine line={line2} />
        </div>
      </div>
    </div>
  )
}

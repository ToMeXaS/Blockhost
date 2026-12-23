import type { ReactNode } from 'react'
import { parseMotd } from '../../../lib/motd'

interface Props {
  picture: ReactNode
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
export function MotdPreview({ picture, name, line1, line2, online, max }: Props) {
  return (
    <div className="overflow-hidden rounded-btn bg-[#0b0b0b] p-2.5">
      <div className="flex items-center gap-3">
        {picture}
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

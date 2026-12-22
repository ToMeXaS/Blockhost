import { memo } from 'react'
import { LEVEL_LABEL, LEVEL_TEXT, logTime, type ParsedLine } from '../lib/logLevel'

/** One console line: its time, then the message. Only problems name their level. */
export const LogLine = memo(function LogLine({
  text,
  level,
  tagEnd
}: ParsedLine & { text: string }) {
  const tagged = tagEnd > 0
  const label = tagged ? LEVEL_LABEL[level] : ''
  return (
    <div className="flex gap-2.5">
      <span className="w-[8ch] shrink-0 text-muted">{tagged ? logTime(text, tagEnd) : null}</span>
      <span className={`min-w-0 flex-1 whitespace-pre-wrap break-words ${LEVEL_TEXT[level]}`}>
        {label && <span className="font-semibold">{label} </span>}
        {tagged ? text.slice(tagEnd) : text}
      </span>
    </div>
  )
})

import { CONTENT_SOURCE_LABELS, type ContentSource } from '../../../../../shared/types'
import { Badge } from '../../../components/ui'

/** Where a plugin came from, in words. */
export const sourceLabel = (source: ContentSource | 'manual'): string =>
  source === 'manual' ? 'Added manually' : CONTENT_SOURCE_LABELS[source]

export function SourceBadge({ source }: { source: ContentSource | 'manual' }) {
  return <Badge>{sourceLabel(source)}</Badge>
}

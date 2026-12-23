import { Button } from '../../../components/ui'
import type { Drafts } from '../../../hooks/useDrafts'
import { draftText } from '../../../lib/drafts'

/** Every unsaved change on the page, with one button to save them and one to undo them. */
export function SaveBar({ drafts, serverUp }: { drafts: Drafts; serverUp: boolean }) {
  const { summary, saving, save, discard } = drafts
  if (summary.count === 0 && !saving) return null
  return (
    // Toasts look for this and make room (see Toaster).
    <div
      data-save-bar
      className="mb-4 mt-3 flex shrink-0 items-center gap-2.5 rounded-card bg-panel-2 py-2.5 pl-4 pr-2.5"
    >
      <span
        role="status"
        className={`min-w-0 flex-1 text-[13px] ${summary.blocked ? 'text-danger' : 'text-text'}`}
      >
        {draftText(summary, serverUp)}
      </span>
      <Button disabled={saving} onClick={discard}>
        Discard
      </Button>
      <Button
        variant="primary"
        disabled={saving || summary.blocked !== undefined}
        onClick={() => void save()}
      >
        {saving ? 'Saving…' : 'Save changes'}
      </Button>
    </div>
  )
}

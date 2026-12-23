import type { ServerView } from '../../../shared/types'
import { Button } from './ui'

/** What the dashboard says instead of performance while the server isn't running. */
export function StatePanel({
  server,
  busy,
  onStart
}: {
  server: ServerView
  busy: boolean
  onStart: () => void
}) {
  const { status, name } = server
  const [title, text] =
    status === 'starting'
      ? [`${name} is starting`, 'Players can join as soon as it says Running.']
      : status === 'stopping'
        ? [`${name} is stopping`, 'It saves the worlds first.']
        : status === 'crashed'
          ? [`${name} crashed`, 'The console below shows what went wrong.']
          : [`${name} is stopped`, 'Nobody can join until you start it.']
  const off = status === 'stopped' || status === 'crashed'
  return (
    <section className="rounded-card bg-panel px-5 py-5">
      <h2 className="truncate text-lg font-semibold leading-6">{title}</h2>
      <p className="mt-1 text-muted">{text}</p>
      {off && (
        <Button variant="go" className="mt-4" disabled={busy} onClick={onStart}>
          Start server
        </Button>
      )}
    </section>
  )
}

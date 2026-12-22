import type { ImportInspection } from '../../../shared/types'
import { FolderIcon } from './icons'
import { Button, ErrorText, Notice, TextLink } from './ui'

/** The "Existing folder" block at the top of the New server wizard. */
export function ImportFolderPicker({
  inspection,
  picking,
  error,
  onPick
}: {
  inspection: ImportInspection | null
  picking: boolean
  error: string | null
  onPick: () => void
}) {
  const importable = inspection !== null && inspection.launch !== null

  return (
    <div className="space-y-3">
      {inspection ? (
        <div className="flex items-start justify-between gap-3 rounded-card border border-border p-4">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-text-2">Server folder</div>
            <p className="mt-1 break-all font-mono text-[13px] text-muted">{inspection.dir}</p>
          </div>
          <TextLink disabled={picking} onClick={onPick}>
            {picking ? 'Opening…' : 'Change…'}
          </TextLink>
        </div>
      ) : (
        <div className="space-y-3 rounded-card border border-border p-4">
          <p className="text-sm text-text-2">
            Pick the folder that holds your server's .jar file and server.properties. Nothing is
            copied or moved.
          </p>
          <Button variant="primary" disabled={picking} onClick={onPick}>
            <FolderIcon className="h-4 w-4" />
            {picking ? 'Opening…' : 'Choose folder…'}
          </Button>
        </div>
      )}

      {error && <ErrorText>{error}</ErrorText>}

      {inspection && !importable && (
        <Notice tone="danger">
          <p className="font-medium">This folder doesn't look like a Minecraft server.</p>
          {inspection.warnings.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {inspection.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
        </Notice>
      )}

      {importable &&
        inspection.warnings.map((w) => (
          <Notice key={w} tone="warn">
            {w}
          </Notice>
        ))}
    </div>
  )
}

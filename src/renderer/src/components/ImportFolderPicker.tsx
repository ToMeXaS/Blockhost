import type { ImportInspection } from '../../../shared/types'
import { FolderIcon } from './icons'
import { Button, ErrorText, Field, Notice } from './ui'

/** Picks the folder of a server that already exists, and says what was found in it. */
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
        <Field label="Server folder">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 break-all rounded-btn bg-inset px-2.5 py-[7px] font-mono text-[13px]">
              {inspection.dir}
            </p>
            <Button disabled={picking} onClick={onPick}>
              {picking ? 'Opening…' : 'Choose another'}
            </Button>
          </div>
        </Field>
      ) : (
        <div className="flex flex-col items-start gap-3">
          <p className="max-w-[60ch] text-text-2">
            Pick the folder with your server’s .jar file and server.properties in it. It stays where
            it is, and nothing is copied.
          </p>
          <Button variant="primary" disabled={picking} onClick={onPick}>
            <FolderIcon className="h-4 w-4" />
            {picking ? 'Opening…' : 'Choose folder'}
          </Button>
        </div>
      )}

      {error && <ErrorText>{error}</ErrorText>}

      {inspection && !importable && (
        <Notice tone="danger">
          <p className="font-medium">This folder doesn’t look like a Minecraft server.</p>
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

import { useEffect, useId } from 'react'
import { unsavedChanges } from '../lib/unsaved'

/** Reports an editor's unsaved changes for as long as it is open. */
export function useUnsavedChanges(count: number): void {
  const editor = useId()
  useEffect(() => {
    unsavedChanges.set(editor, count)
    return () => unsavedChanges.remove(editor)
  }, [editor, count])
}

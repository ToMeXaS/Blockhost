/** What an element names itself with, apart from its tooltip. */
export interface OwnName {
  /** Its aria-label attribute, if any. */
  label: string | null
  /** Whether it has aria-labelledby (its name is elsewhere; assume it differs from the tip). */
  labelledBy: boolean
  /** Its text content. */
  text: string
}

/**
 * How a tooltip's text reaches screen readers once the native `title` is gone: as the
 * element's name when it has none, as its description when it says something else, or not
 * at all when it just repeats the name.
 */
export function tipAria(own: OwnName, tip: string): 'label' | 'describe' | 'none' {
  if (own.labelledBy) return 'describe'
  const name = own.label?.trim() || own.text.trim()
  if (!name) return 'label'
  return name === tip.trim() ? 'none' : 'describe'
}

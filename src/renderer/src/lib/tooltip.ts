/** What an element names and describes itself with, apart from its tooltip. */
export interface OwnName {
  /** Its aria-label attribute, if any. */
  label: string | null
  /** Whether it has aria-labelledby (its name is elsewhere; assume it differs from the tip). */
  labelledBy: boolean
  /** Whether it has an aria-describedby or aria-description of its own. */
  described: boolean
  /** Its rendered text (innerText, so text hidden with display:none doesn't count). */
  text: string
}

/**
 * How a tooltip's text reaches screen readers while its `title` is lifted off the element:
 * as the element's name when it shows none, as its description when it says something else
 * (unless it already has one), or not at all when it just repeats the name.
 */
export function tipAria(own: OwnName, tip: string): 'label' | 'describe' | 'none' {
  const name = own.labelledBy ? null : own.label?.trim() || own.text.trim()
  if (name === '') return 'label'
  if (name === tip.trim() || own.described) return 'none'
  return 'describe'
}

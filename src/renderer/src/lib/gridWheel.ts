export interface WheelInput {
  deltaX: number
  deltaY: number
  /** WheelEvent.deltaMode: 0 pixels, 1 lines, 2 pages. */
  deltaMode: number
  shiftKey: boolean
  ctrlKey: boolean
  overHeader: boolean
  canScrollX: boolean
  canScrollY: boolean
  clientWidth: number
}

const LINE_PX = 16

/**
 * Decides how a mouse wheel turn over a data grid scrolls it sideways.
 * Returns the pixels to add to scrollLeft, or null to leave the event to the browser.
 */
export function wheelToHorizontal(w: WheelInput): number | null {
  if (w.ctrlKey || !w.canScrollX) return null
  if (Math.abs(w.deltaX) > Math.abs(w.deltaY) || w.deltaY === 0) return null
  if (!(w.overHeader || !w.canScrollY || w.shiftKey)) return null
  const unit = w.deltaMode === 1 ? LINE_PX : w.deltaMode === 2 ? w.clientWidth : 1
  return w.deltaY * unit
}

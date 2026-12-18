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
  /** Whether the page around the grid can still scroll in the wheel's direction. */
  canScrollPage: boolean
  clientWidth: number
}

const LINE_PX = 16

/**
 * Decides how a mouse wheel turn over a data grid scrolls it sideways.
 * Returns the pixels to add to scrollLeft, or null to leave the event to the browser.
 *
 * Over the header or with Shift it always goes sideways. Over the body it only does when the
 * wheel would otherwise do nothing: the grid has no rows to scroll and the page can't scroll
 * further that way. So a short grid never swallows the page's scrolling.
 */
export function wheelToHorizontal(w: WheelInput): number | null {
  if (w.ctrlKey || !w.canScrollX) return null
  if (Math.abs(w.deltaX) > Math.abs(w.deltaY) || w.deltaY === 0) return null
  if (!w.overHeader && !w.shiftKey && (w.canScrollY || w.canScrollPage)) return null
  const unit = w.deltaMode === 1 ? LINE_PX : w.deltaMode === 2 ? w.clientWidth : 1
  return w.deltaY * unit
}

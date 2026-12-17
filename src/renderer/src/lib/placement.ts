// Fixed-position placement for popups pinned to an element (dropdown lists and tooltips).

export interface AnchorRect {
  top: number
  bottom: number
  left: number
  right: number
}
export interface Size {
  width: number
  height: number
}

const MARGIN = 8

function clampLeft(left: number, width: number, viewport: Size): number {
  return Math.min(Math.max(MARGIN, left), viewport.width - MARGIN - width)
}

/** The dropdown list's tallest size, matching the Select popup's max height. */
export const DROPDOWN_MAX_HEIGHT = 300

/**
 * Below the anchor if it fits, else above if that fits, else on the roomier side with its
 * height capped to the room there.
 */
export function placeDropdown(
  anchor: AnchorRect,
  popup: Size,
  viewport: Size,
  gap = 4
): { top: number; left: number; maxHeight: number } {
  const roomBelow = viewport.height - MARGIN - (anchor.bottom + gap)
  const roomAbove = anchor.top - gap - MARGIN
  const below = popup.height <= roomBelow || (popup.height > roomAbove && roomBelow >= roomAbove)
  const maxHeight = Math.min(DROPDOWN_MAX_HEIGHT, below ? roomBelow : roomAbove)
  const top = below ? anchor.bottom + gap : anchor.top - gap - Math.min(popup.height, maxHeight)
  return { top, left: clampLeft(anchor.left, popup.width, viewport), maxHeight }
}

/** Centred above the anchor, or below it when there's no room above; kept inside the window. */
export function placeTooltip(
  anchor: AnchorRect,
  bubble: Size,
  viewport: Size,
  gap = 6
): { top: number; left: number } {
  const above = anchor.top - gap - bubble.height
  const top = above >= MARGIN ? above : anchor.bottom + gap
  const centre = (anchor.left + anchor.right) / 2
  return { top, left: clampLeft(centre - bubble.width / 2, bubble.width, viewport) }
}

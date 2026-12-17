import { describe, expect, it } from 'vitest'
import { placeDropdown, placeTooltip } from './placement'

const viewport = { width: 1000, height: 800 }
const rect = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height
})

describe('placeDropdown', () => {
  it('opens below the anchor, aligned to its left edge', () => {
    const anchor = rect(100, 100, 200, 36)
    expect(placeDropdown(anchor, { width: 240, height: 200 }, viewport)).toEqual({
      top: 140,
      left: 100,
      maxHeight: 300
    })
  })

  it('flips above when there is no room below', () => {
    const anchor = rect(100, 700, 200, 36)
    expect(placeDropdown(anchor, { width: 240, height: 200 }, viewport)).toEqual({
      top: 496,
      left: 100,
      maxHeight: 300
    })
  })

  it('uses the roomier side and caps the height when neither side fits', () => {
    const small = { width: 1000, height: 300 }
    const anchor = rect(100, 100, 200, 36)
    // Below: 300 - 8 - 140 = 152 px. Above: 100 - 4 - 8 = 88 px.
    expect(placeDropdown(anchor, { width: 240, height: 250 }, small)).toEqual({
      top: 140,
      left: 100,
      maxHeight: 152
    })
    const low = rect(100, 200, 200, 36)
    // Below: 300 - 8 - 240 = 52 px. Above: 200 - 4 - 8 = 188 px.
    expect(placeDropdown(low, { width: 240, height: 250 }, small)).toEqual({
      top: 8,
      left: 100,
      maxHeight: 188
    })
  })

  it('keeps the popup inside the window horizontally', () => {
    const anchor = rect(900, 100, 90, 36)
    expect(placeDropdown(anchor, { width: 240, height: 100 }, viewport).left).toBe(752)
  })
})

describe('placeTooltip', () => {
  it('centres the bubble above the anchor', () => {
    const anchor = rect(400, 300, 100, 30)
    expect(placeTooltip(anchor, { width: 120, height: 28 }, viewport)).toEqual({
      top: 266,
      left: 390
    })
  })

  it('flips below when there is no room above', () => {
    const anchor = rect(400, 10, 100, 30)
    expect(placeTooltip(anchor, { width: 120, height: 28 }, viewport)).toEqual({
      top: 46,
      left: 390
    })
  })

  it('clamps to the viewport with an 8 px margin', () => {
    expect(placeTooltip(rect(0, 300, 20, 20), { width: 120, height: 28 }, viewport).left).toBe(8)
    expect(placeTooltip(rect(990, 300, 10, 20), { width: 120, height: 28 }, viewport).left).toBe(
      872
    )
  })
})

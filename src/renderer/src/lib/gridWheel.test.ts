import { describe, expect, it } from 'vitest'
import { wheelToHorizontal, type WheelInput } from './gridWheel'

const base: WheelInput = {
  deltaX: 0,
  deltaY: 100,
  deltaMode: 0,
  shiftKey: false,
  ctrlKey: false,
  overHeader: false,
  canScrollX: true,
  canScrollY: false,
  canScrollPage: false,
  clientWidth: 800
}
const wheel = (o: Partial<WheelInput>) => wheelToHorizontal({ ...base, ...o })

describe('wheelToHorizontal', () => {
  it('scrolls sideways when neither the grid nor the page can scroll that way', () => {
    expect(wheel({})).toBe(100)
    expect(wheel({ deltaY: -40 })).toBe(-40)
  })
  it('leaves vertical scrolling alone over the body of a tall grid', () => {
    expect(wheel({ canScrollY: true })).toBeNull()
  })
  it('scrolls sideways over the header or with shift on a tall grid', () => {
    expect(wheel({ canScrollY: true, overHeader: true })).toBe(100)
    expect(wheel({ canScrollY: true, shiftKey: true })).toBe(100)
  })
  it('lets the page scroll over the body of a short grid while the page still can', () => {
    expect(wheel({ canScrollPage: true })).toBeNull()
    expect(wheel({ canScrollPage: true, deltaY: -40 })).toBeNull()
  })
  it('still scrolls sideways over the header or with shift while the page can scroll', () => {
    expect(wheel({ canScrollPage: true, overHeader: true })).toBe(100)
    expect(wheel({ canScrollPage: true, shiftKey: true })).toBe(100)
  })
  it('ignores zoom, sideways gestures and grids that fit', () => {
    expect(wheel({ ctrlKey: true })).toBeNull()
    expect(wheel({ deltaX: 120, deltaY: 30 })).toBeNull()
    expect(wheel({ deltaY: 0 })).toBeNull()
    expect(wheel({ canScrollX: false })).toBeNull()
  })
  it('normalises line and page deltas', () => {
    expect(wheel({ deltaMode: 1, deltaY: 3 })).toBe(48)
    expect(wheel({ deltaMode: 2, deltaY: 1 })).toBe(800)
  })
})

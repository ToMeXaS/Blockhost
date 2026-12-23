import { describe, expect, it } from 'vitest'
import { assignBlocks, BLOCK_IDS, BLOCKS, NEUTRAL_TINT, tintFromPixels } from './blocks'

const pixels = (...rgba: number[][]): Uint8ClampedArray => new Uint8ClampedArray(rgba.flat())

describe('BLOCKS', () => {
  it('draws every block as 8 rows of 8 known shades', () => {
    for (const id of BLOCK_IDS) {
      const { art, shades } = BLOCKS[id]
      expect(art).toHaveLength(8)
      for (const row of art) {
        expect(row).toHaveLength(8)
        for (const digit of row) expect(shades[Number(digit) - 1]).toBeDefined()
      }
    }
  })
})

describe('assignBlocks', () => {
  it('gives servers different blocks in list order', () => {
    const blocks = assignBlocks(['a', 'b', 'c'], {})
    expect(blocks).toEqual({ a: BLOCK_IDS[0], b: BLOCK_IDS[1], c: BLOCK_IDS[2] })
  })

  it('keeps the block a server already has', () => {
    expect(assignBlocks(['a', 'b'], { b: BLOCK_IDS[0]! })).toEqual({
      a: BLOCK_IDS[1],
      b: BLOCK_IDS[0]
    })
  })

  it('forgets removed servers so their block can be used again', () => {
    expect(assignBlocks(['b'], { a: BLOCK_IDS[0]! })).toEqual({ b: BLOCK_IDS[0] })
  })

  it('ignores saved blocks that no longer exist', () => {
    expect(assignBlocks(['a'], { a: 'cheese' })).toEqual({ a: BLOCK_IDS[0] })
  })

  it('repeats blocks evenly once all are used', () => {
    const ids = Array.from({ length: BLOCK_IDS.length + 2 }, (_, i) => `s${i}`)
    const used = Object.values(assignBlocks(ids, {}))
    const counts = BLOCK_IDS.map((id) => used.filter((u) => u === id).length)
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1)
  })
})

describe('tintFromPixels', () => {
  it('finds the hue of a coloured icon', () => {
    expect(tintFromPixels(pixels([220, 40, 40, 255])).hue).toBeGreaterThan(15)
    expect(tintFromPixels(pixels([220, 40, 40, 255])).hue).toBeLessThan(40)
    const green = tintFromPixels(pixels([60, 170, 60, 255], [128, 128, 128, 255]))
    expect(green.hue).toBeGreaterThan(130)
    expect(green.hue).toBeLessThan(155)
  })

  it('averages hues around the red end of the circle', () => {
    // Pinkish red and orange-red sit on both sides of 0 degrees.
    const { hue } = tintFromPixels(pixels([230, 40, 110, 255], [230, 60, 30, 255]))
    expect(hue < 60 || hue > 340).toBe(true)
  })

  it('is neutral for grey and see-through icons', () => {
    expect(tintFromPixels(pixels([90, 90, 90, 255], [200, 200, 200, 255]))).toEqual(NEUTRAL_TINT)
    expect(tintFromPixels(pixels([255, 0, 0, 0]))).toEqual(NEUTRAL_TINT)
    expect(tintFromPixels(pixels())).toEqual(NEUTRAL_TINT)
  })
})

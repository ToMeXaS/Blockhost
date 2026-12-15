import { describe, expect, it } from 'vitest'
import { squareCrop } from './iconCrop'

describe('squareCrop', () => {
  it('centers the largest square', () => {
    expect(squareCrop(200, 100)).toEqual({ sx: 50, sy: 0, size: 100 })
    expect(squareCrop(100, 300)).toEqual({ sx: 0, sy: 100, size: 100 })
    expect(squareCrop(64, 64)).toEqual({ sx: 0, sy: 0, size: 64 })
  })
})

import { describe, expect, it } from 'vitest'
import { dayTime } from './format'

const at = (y: number, mo: number, d: number, h: number, mi: number) =>
  new Date(y, mo - 1, d, h, mi)
const now = at(2026, 12, 23, 9, 5).getTime()
const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

describe('dayTime', () => {
  it('names today and yesterday by calendar day, not by hours passed', () => {
    const today = at(2026, 12, 23, 0, 1)
    const lateYesterday = at(2026, 12, 22, 23, 59)
    expect(dayTime(today.toISOString(), now)).toBe(`Today, ${time(today)}`)
    expect(dayTime(lateYesterday.toISOString(), now)).toBe(`Yesterday, ${time(lateYesterday)}`)
  })

  it('gives the date before that, with the year only when it is another one', () => {
    expect(dayTime(at(2026, 12, 21, 8, 0).toISOString(), now)).toMatch(/21.*, .*8:00/)
    expect(dayTime(at(2026, 12, 21, 8, 0).toISOString(), now)).not.toMatch(/2026/)
    expect(dayTime(at(2025, 12, 23, 8, 0).toISOString(), now)).toMatch(/2025/)
  })
})

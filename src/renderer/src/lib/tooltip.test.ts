import { describe, expect, it } from 'vitest'
import { tipAria } from './tooltip'

const own = (label: string | null, labelledBy = false, text = '') => ({ label, labelledBy, text })

describe('tipAria', () => {
  it('labels an element that has no name of its own (an icon-only button)', () => {
    expect(tipAria(own(null), 'Copy')).toBe('label')
    expect(tipAria(own('  ', false, '  \n'), 'Copy')).toBe('label')
  })

  it('describes a named element whose tip says something else', () => {
    expect(tipAria(own('Stop server'), 'Stops after saving the world')).toBe('describe')
    expect(tipAria(own(null, false, 'my-world'), 'C:\servers\my-world')).toBe('describe')
    expect(tipAria(own(null, true), 'More info')).toBe('describe')
  })

  it('adds nothing when the tip repeats the name', () => {
    expect(tipAria(own('Copy'), 'Copy')).toBe('none')
    expect(tipAria(own(null, false, ' Survival '), 'Survival')).toBe('none')
  })
})

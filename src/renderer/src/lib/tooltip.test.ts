import { describe, expect, it } from 'vitest'
import { tipAria, type OwnName } from './tooltip'

const own = (o: Partial<OwnName>): OwnName => ({
  label: null,
  labelledBy: false,
  described: false,
  text: '',
  ...o
})

describe('tipAria', () => {
  it('labels an element that shows no name of its own (an icon-only button)', () => {
    expect(tipAria(own({}), 'Copy')).toBe('label')
    expect(tipAria(own({ label: '  ', text: '  \n' }), 'Copy')).toBe('label')
  })

  it('describes a named element whose tip says something else', () => {
    expect(tipAria(own({ label: 'Stop server' }), 'Stops after saving the world')).toBe('describe')
    expect(tipAria(own({ text: 'my-world' }), 'C:\servers\my-world')).toBe('describe')
    expect(tipAria(own({ labelledBy: true }), 'More info')).toBe('describe')
  })

  it('adds nothing when the tip repeats the name', () => {
    expect(tipAria(own({ label: 'Copy' }), 'Copy')).toBe('none')
    expect(tipAria(own({ text: ' Survival ' }), 'Survival')).toBe('none')
  })

  it('keeps a description the element already has', () => {
    expect(tipAria(own({ text: 'Retry', described: true }), 'Timed out')).toBe('none')
  })
})

import { describe, expect, it } from 'vitest'
import type { ConfigNode } from '../../../shared/types'
import { commentText, GENERAL_SECTION, keyLabel, nodeText, pathKey, yamlSections } from './yamlTree'

const NODES: ConfigNode[] = [
  { path: ['verbose'], kind: 'bool', value: false },
  { path: ['settings'], kind: 'map', comment: 'Core settings' },
  { path: ['settings', 'allow-end'], kind: 'bool', value: true, comment: 'Allow the End' },
  { path: ['settings', 'chunk-gc'], kind: 'map' },
  { path: ['settings', 'chunk-gc', 'period-in-ticks'], kind: 'number', value: 600, source: '600' },
  { path: ['settings', 'aliases'], kind: 'list', value: ['a', 'b'] },
  { path: ['empty'], kind: 'map' }
]

describe('yamlSections', () => {
  it('builds one section per top-level map plus General, grouping by parent path', () => {
    const sections = yamlSections(NODES)
    expect(sections.map((s) => [s.id, s.label, s.count])).toEqual([
      [GENERAL_SECTION, 'General', 1],
      ['settings', 'settings', 3]
    ])
    expect(sections[1].description).toBe('Core settings')
    expect(sections[1].groups.map((g) => [g.parent, g.nodes.map((n) => n.path.at(-1))])).toEqual([
      ['', ['allow-end', 'aliases']],
      ['chunk-gc', ['period-in-ticks']]
    ])
  })

  it('filters by path, value and comment', () => {
    expect(
      yamlSections(NODES, 'period').flatMap((s) => s.groups.flatMap((g) => g.nodes))
    ).toHaveLength(1)
    expect(yamlSections(NODES, 'the end')[0].groups[0].nodes[0].path).toEqual([
      'settings',
      'allow-end'
    ])
    expect(yamlSections(NODES, 'a, b')[0].groups[0].nodes[0].path).toEqual(['settings', 'aliases'])
    expect(yamlSections(NODES, 'zzz')).toEqual([])
  })

  it('matches edited values instead of saved ones', () => {
    const edits = new Map([[pathKey(['verbose']), true]])
    expect(yamlSections(NODES, 'true', edits).map((s) => s.id)).toContain(GENERAL_SECTION)
  })
})

describe('keyLabel', () => {
  it('turns a dashed key into words and leaves other names alone', () => {
    expect(keyLabel('max-auto-save-chunks-per-tick')).toBe('Max auto save chunks per tick')
    expect(keyLabel('verbose')).toBe('Verbose')
    expect(keyLabel('minecraft:zombie')).toBe('minecraft:zombie')
    expect(keyLabel('spawnLimits')).toBe('spawnLimits')
  })
})

describe('commentText', () => {
  it('joins lines that were only wrapped to fit the file', () => {
    expect(
      commentText(
        'Set to `true` if the server will match the chunk send radius that clients have in their view\ndistance settings.'
      )
    ).toBe(
      'Set to true if the server will match the chunk send radius that clients have in their view distance settings.'
    )
  })

  it('keeps short lines and lists on their own lines', () => {
    expect(commentText('Modes:\n- one\n- two')).toBe('Modes:\n- one\n- two')
    const long = 'These are all of the values that this setting understands at the moment:'
    expect(commentText(`${long}\n- one`)).toBe(`${long}\n- one`)
  })

  it('does not take a negative number at the start of a line for a list', () => {
    const long = 'The maximum rate at which chunks will load for any player. Set to'
    expect(commentText(`${long}\n-1 to disable this limit.`)).toBe(
      `${long} -1 to disable this limit.`
    )
  })
})

describe('nodeText', () => {
  it('renders values for display and search', () => {
    expect(nodeText(['a', 'b'])).toBe('a, b')
    expect(nodeText(false)).toBe('false')
    expect(nodeText(undefined)).toBe('')
  })
})

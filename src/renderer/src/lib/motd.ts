export const MC_COLORS: Record<string, { name: string; hex: string }> = {
  '0': { name: 'Black', hex: '#000000' },
  '1': { name: 'Dark blue', hex: '#0000AA' },
  '2': { name: 'Dark green', hex: '#00AA00' },
  '3': { name: 'Dark aqua', hex: '#00AAAA' },
  '4': { name: 'Dark red', hex: '#AA0000' },
  '5': { name: 'Dark purple', hex: '#AA00AA' },
  '6': { name: 'Gold', hex: '#FFAA00' },
  '7': { name: 'Gray', hex: '#AAAAAA' },
  '8': { name: 'Dark gray', hex: '#555555' },
  '9': { name: 'Blue', hex: '#5555FF' },
  a: { name: 'Green', hex: '#55FF55' },
  b: { name: 'Aqua', hex: '#55FFFF' },
  c: { name: 'Red', hex: '#FF5555' },
  d: { name: 'Light purple', hex: '#FF55FF' },
  e: { name: 'Yellow', hex: '#FFFF55' },
  f: { name: 'White', hex: '#FFFFFF' }
}

export const MC_FORMATS: { code: 'l' | 'o' | 'n' | 'm' | 'r'; label: string }[] = [
  { code: 'l', label: 'Bold' },
  { code: 'o', label: 'Italic' },
  { code: 'n', label: 'Underline' },
  { code: 'm', label: 'Strikethrough' },
  { code: 'r', label: 'Reset' }
]

export const MOTD_LINE_LIMIT = 59

const DEFAULT_COLOR = '#AAAAAA'

export interface MotdSpan {
  text: string
  color: string
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
}

type Style = Omit<MotdSpan, 'text'>

const defaultStyle = (): Style => ({
  color: DEFAULT_COLOR,
  bold: false,
  italic: false,
  underline: false,
  strike: false
})

export function parseMotd(line: string): MotdSpan[] {
  const spans: MotdSpan[] = []
  let style = defaultStyle()
  let text = ''

  const push = (chunk: string): void => {
    if (!chunk) return
    const last = spans[spans.length - 1]
    if (last && (Object.keys(style) as (keyof Style)[]).every((k) => last[k] === style[k])) {
      last.text += chunk
    } else {
      spans.push({ text: chunk, ...style })
    }
  }
  const flush = (): void => {
    push(text)
    text = ''
  }

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch !== '§' || i === line.length - 1) {
      text += ch
      continue
    }
    const code = line[i + 1].toLowerCase()
    if (code in MC_COLORS) {
      flush()
      style = { ...defaultStyle(), color: MC_COLORS[code].hex }
    } else if (code === 'l' || code === 'o' || code === 'n' || code === 'm') {
      flush()
      const key = { l: 'bold', o: 'italic', n: 'underline', m: 'strike' }[code] as
        'bold' | 'italic' | 'underline' | 'strike'
      style = { ...style, [key]: true }
    } else if (code === 'r') {
      flush()
      style = defaultStyle()
    } else if (code !== 'k') {
      text += ch + line[i + 1]
    }
    i++
  }
  flush()
  return spans
}

export function visibleLength(line: string): number {
  return parseMotd(line).reduce((sum, span) => sum + span.text.length, 0)
}

export function splitMotd(motd: string): [string, string] {
  const [first, ...rest] = motd.split('\n')
  return [first, rest.join(' ')]
}

export function joinMotd(line1: string, line2: string): string {
  return line2 === '' ? line1 : `${line1}\n${line2}`
}

export function insertAt(
  value: string,
  start: number,
  end: number,
  code: string
): { value: string; caret: number } {
  const inserted = `§${code}`
  return {
    value: value.slice(0, start) + inserted + value.slice(end),
    caret: start + inserted.length
  }
}

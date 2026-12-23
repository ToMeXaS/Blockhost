/** A hue and how strongly it colours the app's surfaces (OKLCH hue in degrees, chroma). */
export interface Tint {
  hue: number
  chroma: number
}

export const NEUTRAL_TINT: Tint = { hue: 265, chroma: 0.008 }
/** Strong enough to tell servers apart, weak enough to stay a dark grey. */
const ICON_CHROMA = 0.015

interface Block {
  /** Colours the digits in `art` refer to, counting from 1. */
  shades: string[]
  /** 8 rows of 8 digits. */
  art: string[]
  tint: Tint
}

const SPECKLE = [
  '12213212',
  '21142113',
  '32211224',
  '12321142',
  '41122312',
  '21231122',
  '13214213',
  '22112321'
]

/** Pixel blocks that stand in for a server's icon, so servers can be told apart at a glance. */
export const BLOCKS = {
  grass: {
    shades: ['#8fc45a', '#7fb24f', '#6b9c42', '#8a6141', '#75502f', '#9b7350'],
    art: [
      '23122312',
      '12312321',
      '31421342',
      '45314435',
      '54544554',
      '44654546',
      '56445644',
      '44545465'
    ],
    tint: { hue: 158, chroma: 0.011 }
  },
  amethyst: {
    shades: ['#d9b3ff', '#b98cf0', '#8f63cf', '#6f48ad'],
    art: [
      '33433343',
      '32134332',
      '42113321',
      '33212411',
      '34322133',
      '21343214',
      '11234332',
      '32433343'
    ],
    tint: { hue: 305, chroma: 0.019 }
  },
  copper: {
    shades: ['#f0a07c', '#dd8059', '#c0674a', '#9a4d38'],
    art: [
      '22222223',
      '21111134',
      '21222134',
      '21232134',
      '21222134',
      '21111134',
      '23333334',
      '34444444'
    ],
    tint: { hue: 48, chroma: 0.013 }
  },
  prismarine: {
    shades: ['#8fd6c8', '#63b7ab', '#4a988f', '#387a75'],
    art: [
      '22322423',
      '21132234',
      '31123221',
      '42234211',
      '23422132',
      '22113243',
      '32112322',
      '24322234'
    ],
    tint: { hue: 195, chroma: 0.015 }
  },
  sand: {
    shades: ['#f0e2ad', '#e2d098', '#d3bd80', '#c4ab6c'],
    art: SPECKLE,
    tint: { hue: 92, chroma: 0.011 }
  },
  lapis: {
    shades: ['#7ba0f2', '#4d74d6', '#3557b4', '#263f8c'],
    art: [
      '33233432',
      '32123343',
      '23212334',
      '34321233',
      '33432123',
      '12334323',
      '21233433',
      '33343212'
    ],
    tint: { hue: 262, chroma: 0.02 }
  },
  crimson: {
    shades: ['#c25a50', '#a8413c', '#8b302d', '#6e2422'],
    art: [
      '23322343',
      '32143232',
      '43211334',
      '23321243',
      '34232132',
      '21343223',
      '13234332',
      '33422313'
    ],
    tint: { hue: 22, chroma: 0.015 }
  },
  end: {
    shades: ['#f4f3c4', '#eceaa9', '#dcd98f', '#c9c67b'],
    art: SPECKLE,
    tint: { hue: 108, chroma: 0.01 }
  }
} satisfies Record<string, Block>

export type BlockId = keyof typeof BLOCKS
export const BLOCK_IDS = Object.keys(BLOCKS) as BlockId[]

const isBlock = (id: string | undefined): id is BlockId => id !== undefined && id in BLOCKS

/**
 * A block for each server: the one it already has, otherwise the least used. Servers that are gone
 * drop out, so their block is free again.
 */
export function assignBlocks(
  serverIds: string[],
  saved: Record<string, string>
): Record<string, BlockId> {
  const uses = new Map<BlockId, number>(BLOCK_IDS.map((id) => [id, 0]))
  const blocks: Record<string, BlockId> = {}
  const use = (serverId: string, block: BlockId): void => {
    blocks[serverId] = block
    uses.set(block, uses.get(block)! + 1)
  }
  for (const id of serverIds) {
    const block = saved[id]
    if (isBlock(block)) use(id, block)
  }
  for (const id of serverIds) {
    if (blocks[id]) continue
    const fewest = Math.min(...uses.values())
    use(
      id,
      BLOCK_IDS.find((block) => uses.get(block) === fewest)!
    )
  }
  return blocks
}

const linear = (channel: number): number => {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** The two colour axes of OKLab; their length is the chroma and their angle the hue. */
function oklabAxes(r: number, g: number, b: number): [number, number] {
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ]
}

/** Below this average chroma an icon counts as grey. */
const GREY_CHROMA = 0.02

/** The tint for a server with its own icon: the icon's main hue, or neutral for a grey one. */
export function tintFromPixels(rgba: Uint8ClampedArray): Tint {
  let sumA = 0
  let sumB = 0
  let opaque = 0
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3]! < 128) continue
    const [a, b] = oklabAxes(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!)
    // Adding the axes up weighs each pixel by its chroma and handles hues either side of 0.
    sumA += a
    sumB += b
    opaque++
  }
  if (opaque === 0 || Math.hypot(sumA, sumB) / opaque < GREY_CHROMA) return NEUTRAL_TINT
  const degrees = (Math.atan2(sumB, sumA) * 180) / Math.PI
  return { hue: Math.round((degrees + 360) % 360), chroma: ICON_CHROMA }
}

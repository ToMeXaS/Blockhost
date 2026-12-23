import { useEffect } from 'react'
import { BLOCKS, NEUTRAL_TINT, tintFromPixels, type Tint } from '../lib/blocks'
import { useServerBlock } from './useServerBlocks'
import { useServerIcon } from './useServerIcon'

const SAMPLE = 16
const iconTints = new Map<string, Tint>()

async function iconTint(icon: string): Promise<Tint> {
  const known = iconTints.get(icon)
  if (known) return known
  const image = new Image()
  image.src = icon
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SAMPLE
  const context = canvas.getContext('2d')
  if (!context) return NEUTRAL_TINT
  context.drawImage(image, 0, 0, SAMPLE, SAMPLE)
  const tint = tintFromPixels(context.getImageData(0, 0, SAMPLE, SAMPLE).data)
  iconTints.set(icon, tint)
  return tint
}

function apply({ hue, chroma }: Tint): void {
  const { style } = document.documentElement
  style.setProperty('--tint-h', String(hue))
  style.setProperty('--tint-c', String(chroma))
}

/** Tints the whole app after the open server, so it's always clear which one is being changed. */
export function useServerTint(serverId: string | undefined): void {
  const icon = useServerIcon(serverId)
  const block = useServerBlock(serverId)
  useEffect(() => {
    if (!serverId) return apply(NEUTRAL_TINT)
    // Still loading: keep the last tint rather than flash another one.
    if (icon === undefined || (icon === null && !block)) return
    if (icon === null) return apply(BLOCKS[block!].tint)
    let alive = true
    iconTint(icon)
      .catch(() => NEUTRAL_TINT)
      .then((tint) => {
        if (alive) apply(tint)
      })
    return () => {
      alive = false
    }
  }, [serverId, icon, block])
}

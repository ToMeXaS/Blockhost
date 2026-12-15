/** The largest centered square inside a w×h image. */
export function squareCrop(w: number, h: number): { sx: number; sy: number; size: number } {
  const size = Math.min(w, h)
  return { sx: Math.floor((w - size) / 2), sy: Math.floor((h - size) / 2), size }
}

/** Center-crops an image to a 64×64 PNG; returns base64 without the data: prefix. */
export async function toIconPng(file: Blob): Promise<string> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('Choose a PNG, JPG or WebP image.')
  }
  try {
    const { sx, sy, size } = squareCrop(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 64
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Choose a PNG, JPG or WebP image.')
    ctx.imageSmoothingEnabled = size > 64
    ctx.drawImage(bitmap, sx, sy, size, size, 0, 0, 64, 64)
    return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '')
  } finally {
    bitmap.close()
  }
}

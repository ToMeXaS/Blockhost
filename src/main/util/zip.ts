import type { Readable } from 'node:stream'
import yauzl from 'yauzl'

export function openZip(path: string): Promise<yauzl.ZipFile> {
  return new Promise((resolvePromise, reject) => {
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (err, zip) =>
      err || !zip ? reject(err ?? new Error('Could not open zip')) : resolvePromise(zip)
    )
  })
}

export async function* eachEntry(zip: yauzl.ZipFile): AsyncGenerator<yauzl.Entry> {
  for (;;) {
    const entry = await new Promise<yauzl.Entry | null>((resolvePromise, reject) => {
      const cleanup = (): void => {
        zip.off('entry', onEntry)
        zip.off('end', onEnd)
        zip.off('error', onError)
      }
      const onEntry = (e: yauzl.Entry): void => {
        cleanup()
        resolvePromise(e)
      }
      const onEnd = (): void => {
        cleanup()
        resolvePromise(null)
      }
      const onError = (err: Error): void => {
        cleanup()
        reject(err)
      }
      zip.on('entry', onEntry)
      zip.on('end', onEnd)
      zip.on('error', onError)
      zip.readEntry()
    })
    if (!entry) return
    yield entry
  }
}

export function openEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolvePromise, reject) => {
    zip.openReadStream(entry, (err, stream) =>
      err || !stream ? reject(err ?? new Error('Could not read zip entry')) : resolvePromise(stream)
    )
  })
}

/** Text of one zip entry, or null if the file isn't a zip, the entry is missing or exceeds maxBytes. */
export async function readZipText(
  zipPath: string,
  entryName: string,
  maxBytes = 1_000_000
): Promise<string | null> {
  let zip: yauzl.ZipFile
  try {
    zip = await openZip(zipPath)
  } catch {
    return null
  }
  try {
    for await (const entry of eachEntry(zip)) {
      if (entry.fileName !== entryName) continue
      if (entry.uncompressedSize > maxBytes) return null
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of await openEntry(zip, entry)) {
        size += (chunk as Buffer).length
        if (size > maxBytes) return null
        chunks.push(chunk as Buffer)
      }
      return Buffer.concat(chunks).toString('utf8')
    }
    return null
  } catch {
    return null
  } finally {
    zip.close()
  }
}

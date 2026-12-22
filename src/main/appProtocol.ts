import { readFile } from 'node:fs/promises'
import { extname, join, relative, sep, isAbsolute } from 'node:path'

/** The interface is served from this private address, never from file://. */
export const APP_SCHEME = 'app'
export const APP_HOST = 'blockhost'
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  // Plugin icons and gallery pictures come from Modrinth, Hangar and SpigotMC.
  "img-src 'self' data: https:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ')

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
}

export function mimeType(file: string): string | null {
  return MIME[extname(file).toLowerCase()] ?? null
}

/** The file an app address points at, or null when it is not one inside `root`. */
export function appFilePath(root: string, url: string): string | null {
  try {
    const { protocol, host, pathname } = new URL(url)
    if (protocol !== `${APP_SCHEME}:` || host !== APP_HOST) return null
    const path = decodeURIComponent(pathname)
    // Only plain forward-slash paths: no NUL, drive letters or Windows separators.
    if (/[\0:\\]/.test(path)) return null
    const file = join(root, path === '/' ? 'index.html' : path)
    const rel = relative(root, file)
    if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null
    return file
  } catch {
    return null
  }
}

export async function serveApp(root: string, url: string): Promise<Response> {
  const file = appFilePath(root, url)
  const type = file && mimeType(file)
  if (!file || !type) return new Response('Not found', { status: 404 })
  try {
    return new Response(new Uint8Array(await readFile(file)), {
      headers: {
        'Content-Type': type,
        'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff'
      }
    })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}

/** Whether a message came from the app's own page rather than an embedded or foreign one. */
export function isAppFrame(
  frame: { origin: string; parent: unknown } | null | undefined,
  origin: string
): boolean {
  return !!frame && frame.parent === null && frame.origin === origin
}

export function sameOrigin(url: string, origin: string): boolean {
  try {
    const { protocol, host } = new URL(url)
    // Custom schemes report an opaque `origin` in Node, so compare the parts.
    return `${protocol}//${host}` === origin
  } catch {
    return false
  }
}

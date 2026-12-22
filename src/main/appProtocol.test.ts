import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_ORIGIN, appFilePath, isAppFrame, mimeType, sameOrigin } from './appProtocol'

const root = resolve('/app/renderer')

describe('appFilePath', () => {
  it('maps app addresses to files in the renderer folder', () => {
    expect(appFilePath(root, `${APP_ORIGIN}/`)).toBe(join(root, 'index.html'))
    expect(appFilePath(root, `${APP_ORIGIN}/assets/a%20b.js?x=1#y`)).toBe(
      join(root, 'assets', 'a b.js')
    )
  })

  it.each([
    'app://other/index.html',
    'https://blockhost/index.html',
    `${APP_ORIGIN}/..%2f..%2fsecret.txt`,
    `${APP_ORIGIN}/..%5c..%5csecret.txt`,
    `${APP_ORIGIN}/C:%5cWindows%5cwin.ini`,
    `${APP_ORIGIN}/%00`,
    `${APP_ORIGIN}/%E0%A4%A`,
    'nonsense'
  ])('refuses %s', (url) => {
    expect(appFilePath(root, url)).toBeNull()
  })
})

describe('mimeType', () => {
  it('knows the files the app ships and nothing else', () => {
    expect(mimeType('x/index.html')).toBe('text/html; charset=utf-8')
    expect(mimeType('x/a.JS')).toBe('text/javascript; charset=utf-8')
    expect(mimeType('x/a.woff2')).toBe('font/woff2')
    expect(mimeType('x/a.exe')).toBeNull()
  })
})

describe('isAppFrame', () => {
  it('accepts only the top frame of the app itself', () => {
    expect(isAppFrame({ origin: APP_ORIGIN, parent: null }, APP_ORIGIN)).toBe(true)
    expect(isAppFrame({ origin: APP_ORIGIN, parent: {} }, APP_ORIGIN)).toBe(false)
    expect(isAppFrame({ origin: 'https://evil.example', parent: null }, APP_ORIGIN)).toBe(false)
    expect(isAppFrame({ origin: 'null', parent: null }, APP_ORIGIN)).toBe(false)
    expect(isAppFrame(null, APP_ORIGIN)).toBe(false)
  })
})

describe('sameOrigin', () => {
  it('compares the whole origin, not a prefix', () => {
    expect(sameOrigin(`${APP_ORIGIN}/index.html`, APP_ORIGIN)).toBe(true)
    expect(sameOrigin('app://blockhost.evil/index.html', APP_ORIGIN)).toBe(false)
    expect(sameOrigin('http://localhost:5173/x', 'http://localhost:5173')).toBe(true)
    expect(sameOrigin('http://localhost:51739/x', 'http://localhost:5173')).toBe(false)
    expect(sameOrigin('nonsense', APP_ORIGIN)).toBe(false)
  })
})

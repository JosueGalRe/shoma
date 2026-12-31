import { readFileSync } from 'node:fs'

import { VitePWA } from 'vite-plugin-pwa'
import { expect, test, vi } from 'vitest'

import viteConfig from '../../vite.config'

vi.mock('vite-plugin-pwa', () => {
  return { VitePWA: vi.fn() }
})

const { head } = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html')

function meta(key: string) {
  const attribute = key.startsWith('og:') ? 'property' : 'name'

  return head.querySelector(`meta[${attribute}="${key}"]`)?.getAttribute('content')
}

test('Loom shares its canonical app URL, title and current description', () => {
  expect(head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://app.shoma.lol/')
  expect(head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href')).toBe('/icon-192.png')
  expect(meta('og:url')).toBe('https://app.shoma.lol/')
  expect(meta('og:type')).toBe('website')
  expect(meta('og:site_name')).toContain('Loom')
  expect(meta('og:title')).toContain('Loom')
  expect(meta('twitter:title')).toBe(meta('og:title'))
  expect(meta('description')).toContain('Loom')
  expect(meta('description')).not.toContain('Rift')
  expect(meta('og:description')).toBe(meta('description'))
  expect(meta('twitter:description')).toBe(meta('description'))
})

test('Open Graph and Twitter share the large Loom preview', () => {
  expect(meta('og:image')).toBe('https://app.shoma.lol/og-image.png')
  expect(meta('og:image:type')).toBe('image/png')
  expect(meta('og:image:width')).toBe('1200')
  expect(meta('og:image:height')).toBe('630')
  expect(meta('og:image:alt')).toContain('Loom')
  expect(meta('twitter:card')).toBe('summary_large_image')
  expect(meta('twitter:image')).toBe(meta('og:image'))
  expect(meta('twitter:image:alt')).toBe(meta('og:image:alt'))
})

test('the Loom preview is a 1200×630 PNG under 250 KB', () => {
  const png = readFileSync('public/og-image.png')

  expect(png.toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
  expect(png.toString('ascii', 12, 16)).toBe('IHDR')
  expect(png.readUInt32BE(16)).toBe(1200)
  expect(png.readUInt32BE(20)).toBe(630)
  expect(png.byteLength).toBeLessThan(250_000)
})

test('Workbox excludes social images from the offline precache', () => {
  viteConfig({ command: 'build', mode: 'production' })

  expect(vi.mocked(VitePWA).mock.calls[0]?.[0]?.injectManifest?.globIgnores).toContain('og-image.*')
})

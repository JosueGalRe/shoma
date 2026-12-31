import { readFileSync } from 'node:fs'

import { expect, test } from 'vitest'

test('Open Graph and Twitter share the large landing preview', () => {
  const { head } = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html')

  function meta(key: string) {
    const attribute = key.startsWith('og:') ? 'property' : 'name'

    return head.querySelector(`meta[${attribute}="${key}"]`)?.getAttribute('content')
  }

  expect(meta('og:image')).toBe('https://shoma.lol/og-image.png')
  expect(meta('og:image:type')).toBe('image/png')
  expect(meta('og:image:width')).toBe('1200')
  expect(meta('og:image:height')).toBe('630')
  expect(meta('og:image:alt')).toMatch(/Conduit.*Loom/)
  expect(meta('twitter:card')).toBe('summary_large_image')
  expect(meta('twitter:image')).toBe(meta('og:image'))
  expect(meta('twitter:image:alt')).toBe(meta('og:image:alt'))
})

test.each([
  ['public/og-image.png', 1200, 630],
  ['../.github/social-preview.png', 1280, 640],
])('%s is a PNG of the required size under 250 KB', (path, width, height) => {
  const png = readFileSync(path)

  expect(png.toString('hex', 0, 8)).toBe('89504e470d0a1a0a')
  expect(png.toString('ascii', 12, 16)).toBe('IHDR')
  expect(png.readUInt32BE(16)).toBe(width)
  expect(png.readUInt32BE(20)).toBe(height)
  expect(png.byteLength).toBeLessThan(250_000)
})

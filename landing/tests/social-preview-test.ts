import { readFileSync } from 'node:fs'

import { expect, test } from 'vitest'

import { en } from '../src/i18n/en'
import { es } from '../src/i18n/es'

test.each([
  { alternate: 'es_ES', copy: en, locale: 'en_US', path: '/' },
  { alternate: 'en_US', copy: es, locale: 'es_ES', path: '/es/' },
])('prerenders complete localized content and social previews for $path', ({ path, copy, locale, alternate }) => {
  const html = readFileSync(`dist/client${path}index.html`, 'utf8')
  const page = new DOMParser().parseFromString(html, 'text/html')
  const { head } = page

  function meta(key: string) {
    const attribute = key.startsWith('og:') ? 'property' : 'name'

    return head.querySelector(`meta[${attribute}="${key}"]`)?.getAttribute('content')
  }

  expect(page.documentElement.lang).toBe(copy.locale)
  expect(page.title).toBe(copy.meta.title)
  expect(meta('description')).toBe(copy.meta.description)
  expect(page.querySelector('main h1')?.textContent).toBe(copy.hero.title)
  expect(page.querySelector('main #faq')?.textContent).toContain(copy.faq.entries[0].question)
  expect(page.querySelector('footer')?.textContent).toContain(copy.footer.disclaimer)
  expect(page.querySelector('template')).toBeNull()
  expect(html).not.toMatch(/%[A-Z_]+%|{{[^}]+}}|<!--(?:app|ssr)-html-->|virtual:stylex|\/src\//)
  expect(head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://shoma.lol${path}`)

  for (const [lang, href] of [
    ['en', '/'],
    ['es', '/es/'],
    ['x-default', '/'],
  ]) {
    expect(head.querySelector(`link[rel="alternate"][hreflang="${lang}"]`)?.getAttribute('href')).toBe(
      `https://shoma.lol${href}`,
    )
  }

  expect(meta('og:type')).toBe('website')
  expect(meta('og:site_name')).toBe('Sho’ma')
  expect(meta('og:url')).toBe(`https://shoma.lol${path}`)
  expect(meta('og:locale')).toBe(locale)
  expect(meta('og:locale:alternate')).toBe(alternate)
  expect(meta('og:title')).toBe(copy.meta.title)
  expect(meta('og:description')).toBe(copy.meta.description)
  expect(meta('og:image')).toBe('https://shoma.lol/og-image.png')
  expect(meta('og:image:type')).toBe('image/png')
  expect(meta('og:image:width')).toBe('1200')
  expect(meta('og:image:height')).toBe('630')
  expect(meta('og:image:alt')).toBe(copy.meta.image)
  expect(meta('twitter:card')).toBe('summary_large_image')
  expect(meta('twitter:title')).toBe(copy.meta.title)
  expect(meta('twitter:description')).toBe(copy.meta.description)
  expect(meta('twitter:image')).toBe(meta('og:image'))
  expect(meta('twitter:image:alt')).toBe(meta('og:image:alt'))
})

test.each(['/', '/es/'])('links the compiled StyleX and global CSS on %s', (path) => {
  const html = readFileSync(`dist/client${path}index.html`, 'utf8')
  const page = new DOMParser().parseFromString(html, 'text/html')
  const href = page.querySelector('link[rel="stylesheet"]')?.getAttribute('href')

  expect(href).toMatch(/^\/assets\/.+\.css$/)

  const css = readFileSync(`dist/client${href}`, 'utf8')

  expect(css).toContain('@font-face')
  expect(css).toContain('scroll-margin-top:88px')
  expect(css).toContain(`.${page.querySelector('h1')?.classList[0]}{`)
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

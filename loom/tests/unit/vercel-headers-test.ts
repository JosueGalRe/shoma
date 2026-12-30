import { expect, test } from 'vitest'

import config from '../../vercel.json'

function headersFor(path: string) {
  const headers = new Headers()

  for (const rule of config.headers) {
    if (new RegExp(`^${rule.source}$`).test(path)) {
      for (const { key, value } of rule.headers) {
        headers.append(key, value)
      }
    }
  }

  return headers
}

test.each(['/', '/index.html', '/manifest.webmanifest', '/pwa-sw.js'])('%s must revalidate on every visit', (path) => {
  expect(headersFor(path).get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
})

test('only generated assets get immutable caching', () => {
  expect(headersFor('/assets/index-DyZDi-Y1.css').get('Cache-Control')).toBe('public, max-age=31536000, immutable')
  expect(headersFor('/queue-pop.mp3').has('Cache-Control')).toBe(false)
})

test('the app denies embedding and limits sniffing and cross-origin referrers', () => {
  const headers = headersFor('/')
  expect(headers.get('X-Frame-Options')).toBe('DENY')
  expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
  expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
})

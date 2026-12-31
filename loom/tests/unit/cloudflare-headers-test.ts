import { readFileSync } from 'node:fs'
import path from 'node:path'

import { expect, test } from 'vitest'

import config from '../../cloudflare.config'

interface HeaderRule {
  headers: { key: string; value: string }[]
  pattern: string
}

function parseHeadersFile(source: string): HeaderRule[] {
  const rules: HeaderRule[] = []
  let current: HeaderRule | null = null

  for (const rawLine of source.split('\n')) {
    const trimmed = rawLine.trim()

    if (trimmed && !trimmed.startsWith('#')) {
      if (/^\s+/.test(rawLine)) {
        if (!current) {
          throw new Error(`Header line without path rule: ${rawLine}`)
        }

        const colonIndex = trimmed.indexOf(':')

        if (colonIndex === -1) {
          throw new Error(`Invalid header line: ${rawLine}`)
        }

        current.headers.push({
          key: trimmed.slice(0, colonIndex).trim(),
          value: trimmed.slice(colonIndex + 1).trim(),
        })
      } else {
        current = { headers: [], pattern: trimmed }
        rules.push(current)
      }
    }
  }

  return rules
}

function matchesPattern(pattern: string, requestPath: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, String.raw`\$&`).replace(/\*/g, '.*')

  return new RegExp(`^${escaped}$`).test(requestPath)
}

function compareCodeUnits(a: string, b: string): number {
  if (a < b) {
    return -1
  }

  if (a > b) {
    return 1
  }

  return 0
}

function headersFor(rules: HeaderRule[], requestPath: string): Headers {
  const headers = new Headers()
  const sorted = rules.toSorted((a, b) => {
    return compareCodeUnits(a.pattern, b.pattern)
  })

  for (const rule of sorted) {
    if (matchesPattern(rule.pattern, requestPath)) {
      for (const { key, value } of rule.headers) {
        headers.append(key, value)
      }
    }
  }

  return headers
}

const headersSource = readFileSync(path.resolve(import.meta.dirname, '../../public/_headers'), 'utf8')
const rules = parseHeadersFile(headersSource)

test.each(['/', '/index.html', '/manifest.webmanifest', '/pwa-sw.js'])('%s must revalidate on every visit', (requestPath) => {
  expect(headersFor(rules, requestPath).get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
})

test('only generated assets get immutable caching', () => {
  expect(headersFor(rules, '/assets/index-DyZDi-Y1.css').get('Cache-Control')).toBe('public, max-age=31536000, immutable')
  expect(headersFor(rules, '/queue-pop.mp3').has('Cache-Control')).toBe(false)
})

test('the app denies embedding and limits sniffing and cross-origin referrers', () => {
  const headers = headersFor(rules, '/')

  expect(headers.get('X-Frame-Options')).toBe('DENY')
  expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
  expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
})

test('Cloudflare Worker config serves Loom on app.shoma.lol as a single-page application', () => {
  expect(config.worker.name).toBe('shoma-loom')
  expect(config.worker.domains).toEqual(['app.shoma.lol'])
  expect(config.worker.workersDev).toBe(false)
  expect(config.worker.assets.notFoundHandling).toBe('single-page-application')
})

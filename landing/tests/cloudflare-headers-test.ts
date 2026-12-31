import { readFileSync } from 'node:fs'
import path from 'node:path'

import { expect, test } from 'vitest'

import config from '../cloudflare.config'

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

const headersSource = readFileSync(path.resolve(import.meta.dirname, '../public/_headers'), 'utf8')
const rules = parseHeadersFile(headersSource)

test.each(['/', '/es/'])('%s gets security headers and relies on Cloudflare revalidation default', (requestPath) => {
  const headers = headersFor(rules, requestPath)

  expect(headers.get('X-Frame-Options')).toBe('DENY')
  expect(headers.get('X-Content-Type-Options')).toBe('nosniff')
  expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
  expect(headers.has('Cache-Control')).toBe(false)
})

test('only hashed build assets receive immutable caching', () => {
  const assetHeaders = headersFor(rules, '/assets/virtual_solid-ssr-entry-client-DmTzoyu7.js')

  expect(assetHeaders.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
  expect(headersFor(rules, '/og-image.png').has('Cache-Control')).toBe(false)
})

test('Cloudflare Worker config targets shoma.lol with trailing-slash HTML handling', () => {
  expect(config.worker.name).toBe('shoma-landing')
  expect(config.worker.domains).toEqual(['shoma.lol'])
  expect(config.worker.workersDev).toBe(false)
  expect(config.worker.assets.htmlHandling).toBe('auto-trailing-slash')
})

import { describe, expect, it } from 'vitest'

import { DEFAULT_LANGUAGE, LANGUAGE_METADATA, SUPPORTED_LANGUAGES } from '@/i18n/locales'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function collectLeafPaths(node: unknown, prefix = ''): string[] {
  if (!isRecord(node)) {
    return [prefix]
  }

  return Object.entries(node).flatMap(([key, value]) => {
    const nextPrefix = prefix ? `${prefix}.${key}` : key

    return collectLeafPaths(value, nextPrefix)
  })
}

describe('i18n resources parity', () => {
  it('keeps every supported language translation key shape aligned with English', async () => {
    const enCatalog = await LANGUAGE_METADATA[DEFAULT_LANGUAGE].load()
    const enLeafPaths = collectLeafPaths(enCatalog).toSorted()

    for (const code of SUPPORTED_LANGUAGES) {
      if (code !== DEFAULT_LANGUAGE) {
        const catalog = await LANGUAGE_METADATA[code].load()
        const leafPaths = collectLeafPaths(catalog)
          .filter((path) => {
            return !/_(?:zero|two|few|many)$/u.test(path)
          })
          .toSorted()

        expect(leafPaths, `locale ${code}`).toEqual(enLeafPaths)
      }
    }
  })
})

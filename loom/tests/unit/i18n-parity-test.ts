import { createMemo, createRoot, flush } from 'solid-js'

import i18next from 'i18next'
import { afterEach, describe, expect, expectTypeOf, test, vi } from 'vitest'

import { resolveLanguage } from '@/i18n/config-utils'
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_METADATA,
  matchSupportedLanguage,
  resolveDdragonLocale,
  SUPPORTED_LANGUAGES,
} from '@/i18n/locales'
import en from '@/i18n/translations/en'

import type { ExtraPluralSuffix, TranslationKey, TranslationNode } from '@/i18n/i18n-types'

const EXTRA_PLURAL_PATTERN = /^(?<base>.+)_(?<suffix>zero|two|few|many)$/u

function leaves(node: TranslationNode, path = ''): [string, string][] {
  if (typeof node === 'string') {
    return [[path, node]]
  }

  return Object.entries(node).flatMap(([key, value]) => {
    return leaves(value, path ? `${path}.${key}` : key)
  })
}

function placeholders(value: string) {
  return (value.match(/\{\{[^}]+\}\}/gu) ?? []).toSorted()
}

function isExtraPluralKey(key: string): { base: string; suffix: ExtraPluralSuffix } | null {
  const match = EXTRA_PLURAL_PATTERN.exec(key)
  const base = match?.groups?.base
  const suffix = match?.groups?.suffix

  if (!base || (suffix !== 'zero' && suffix !== 'two' && suffix !== 'few' && suffix !== 'many')) {
    return null
  }

  return { base, suffix }
}

describe('translation catalogs', () => {
  test('only accepts leaf keys and plural bases', () => {
    expectTypeOf<'social.unread' | 'social.unread_one' | 'social.unread_other'>().toExtend<TranslationKey>()
    expectTypeOf<'social'>().not.toExtend<TranslationKey>()
    expectTypeOf<'social.missing'>().not.toExtend<TranslationKey>()
  })

  test('matches every nonempty leaf, allowed CLDR plural form, and placeholder across all supported languages', async () => {
    const english = new Map(leaves(en))
    const englishPluralBases = new Set(
      [...english.keys()]
        .filter((key) => {
          return key.endsWith('_one') || key.endsWith('_other')
        })
        .map((key) => {
          return key.replace(/_(?:one|other)$/u, '')
        }),
    )

    for (const [key, value] of english) {
      expect(value.trim(), `${DEFAULT_LANGUAGE}: ${key}`).not.toBe('')
    }

    for (const code of SUPPORTED_LANGUAGES) {
      if (code === DEFAULT_LANGUAGE) {
        // Already checked as the baseline catalog.
        expect(LANGUAGE_METADATA[code].ddragonLocale).toMatch(/^[a-z]{2,3}_[A-Z]{2}$/u)
      } else {
        const catalog = await LANGUAGE_METADATA[code].load()
        const localized = new Map(leaves(catalog))

        expect(LANGUAGE_METADATA[code].ddragonLocale).toMatch(/^[a-z]{2,3}_[A-Z]{2}$/u)

        for (const [key, englishValue] of english) {
          const translated = localized.get(key)

          expect(translated, `${code}: missing ${key}`).toBeDefined()
          expect((translated ?? '').trim(), `${code}: empty ${key}`).not.toBe('')
          expect(placeholders(translated ?? ''), `${code}: ${key}`).toEqual(placeholders(englishValue))
        }

        for (const [key, translated] of localized) {
          if (!english.has(key)) {
            const extraPlural = isExtraPluralKey(key)

            expect(extraPlural, `${code}: unexpected extra key ${key}`).not.toBeNull()
            expect(englishPluralBases.has(extraPlural?.base ?? ''), `${code}: non-plural base for ${key}`).toBe(true)
            expect(translated.trim(), `${code}: empty ${key}`).not.toBe('')

            const reference = english.get(`${extraPlural?.base}_other`) ?? ''

            expect(placeholders(translated), `${code}: ${key}`).toEqual(placeholders(reference))
          }
        }
      }
    }
  })
})

describe('locale registry helpers', () => {
  test('matches exact BCP-47 tags and primary subtags case-insensitively', () => {
    expect(matchSupportedLanguage('en')).toBe('en')
    expect(matchSupportedLanguage('es')).toBe('es')
    expect(matchSupportedLanguage('ES_mx')).toBe('es')
    expect(matchSupportedLanguage('es-419')).toBe('es')
    expect(matchSupportedLanguage('en-GB')).toBe('en')
    expect(matchSupportedLanguage('pt-BR')).toBe('pt-BR')
    expect(matchSupportedLanguage('pt_pt')).toBe('pt-BR')
    expect(matchSupportedLanguage('fr-CA')).toBe('fr')
    expect(matchSupportedLanguage('de-AT')).toBe('de')
    expect(matchSupportedLanguage('it-IT')).toBe('it')
    expect(matchSupportedLanguage('pl')).toBe('pl')
    expect(matchSupportedLanguage('tr-TR')).toBe('tr')
    expect(matchSupportedLanguage('ko-KR')).toBe('ko')
    expect(matchSupportedLanguage('ja-JP')).toBe('ja')
    expect(matchSupportedLanguage('zh-TW')).toBe('zh-TW')
    expect(matchSupportedLanguage('ru-RU')).toBe('ru')
    expect(matchSupportedLanguage('sv-SE')).toBeNull()
    expect(matchSupportedLanguage('')).toBeNull()
    expect(matchSupportedLanguage(null)).toBeNull()
  })

  test('maps registered languages to Riot Data Dragon locales and preserves qualified tags', () => {
    expect(resolveDdragonLocale('en')).toBe('en_US')
    expect(resolveDdragonLocale('es')).toBe('es_MX')
    expect(resolveDdragonLocale('es-419')).toBe('es_MX')
    expect(resolveDdragonLocale('pt-BR')).toBe('pt_BR')
    expect(resolveDdragonLocale('fr')).toBe('fr_FR')
    expect(resolveDdragonLocale('de')).toBe('de_DE')
    expect(resolveDdragonLocale('it')).toBe('it_IT')
    expect(resolveDdragonLocale('pl')).toBe('pl_PL')
    expect(resolveDdragonLocale('tr')).toBe('tr_TR')
    expect(resolveDdragonLocale('ko')).toBe('ko_KR')
    expect(resolveDdragonLocale('ja')).toBe('ja_JP')
    expect(resolveDdragonLocale('zh-TW')).toBe('zh_TW')
    expect(resolveDdragonLocale('ru')).toBe('ru_RU')
    expect(resolveDdragonLocale('vi_VN')).toBe('vi_VN')
    expect(resolveDdragonLocale('')).toBe('en_US')
  })
})

describe('language preference', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test.each([
    [{ language: 'en', languages: ['sv', 'ES-mx', 'en-US'] }, 'es'],
    [{ language: 'es', languages: ['en-GB', 'es'] }, 'en'],
    [{ language: 'es', languages: ['est', 'sv-SE'] }, 'en'],
    [{ language: 'es-419', languages: [] }, 'es'],
    [{ language: 'es' }, 'es'],
    [{ languages: [null, 42, 'es-ES'] }, 'es'],
    [undefined, 'en'],
  ])('uses the first supported language in %j', (browser, expected) => {
    vi.stubGlobal('navigator', browser)
    expect(resolveLanguage()).toBe(expected)
  })

  test('sets the document language before the first event and updates reactive plural copy', async () => {
    const initialLang = document.documentElement.lang
    const initialDir = document.documentElement.dir
    const onBoot = vi.fn(() => {
      return document.documentElement.lang
    })

    document.documentElement.lang = 'en'
    vi.stubGlobal('navigator', { languages: ['sv-SE', 'es-MX'] })
    i18next.on('languageChanged', onBoot)

    try {
      const { i18n, t } = await import('@/i18n')
      const { dispose, label } = createRoot((dispose) => {
        const label = createMemo(() => {
          return t('social.unread', { count: 2 })
        })

        return { dispose, label }
      })

      try {
        flush()
        expect(onBoot).toHaveReturnedWith('es')
        expect(document.documentElement.lang).toBe('es')
        expect(document.documentElement.dir).toBe('ltr')
        expect(t('social.unread', { count: 1 })).toBe('1 mensaje sin leer')
        expect(label()).toBe('2 mensajes sin leer')

        await i18n.changeLanguage('en')
        flush()
        expect(document.documentElement.lang).toBe('en')
        expect(label()).toBe('2 unread messages')
      } finally {
        dispose()
      }
    } finally {
      i18next.off('languageChanged', onBoot)
      document.documentElement.lang = initialLang
      document.documentElement.dir = initialDir
    }
  })
})

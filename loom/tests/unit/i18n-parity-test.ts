import { createMemo, createRoot, flush } from 'solid-js'

import i18next from 'i18next'
import { afterEach, describe, expect, expectTypeOf, test, vi } from 'vitest'

import { resolveLanguage } from '@/i18n/config-utils'
import en from '@/i18n/translations/en'
import es from '@/i18n/translations/es'

import type { TranslationKey, TranslationNode } from '@/i18n/i18n-types'

function leaves(node: TranslationNode, path = ''): [string, string][] {
  if (typeof node === 'string') {
    return [[path, node]]
  }

  return Object.entries(node).flatMap(([key, value]) => {
    return leaves(value, path ? `${path}.${key}` : key)
  })
}

function placeholders(value: string) {
  return (value.match(/\{\{[^}]+\}\}/gu) ?? []).sort()
}

describe('translation catalogs', () => {
  test('only accepts leaf keys and plural bases', () => {
    expectTypeOf<'social.unread' | 'social.unread_one' | 'social.unread_other'>().toExtend<TranslationKey>()
    expectTypeOf<'social'>().not.toExtend<TranslationKey>()
    expectTypeOf<'social.missing'>().not.toExtend<TranslationKey>()
  })

  test('matches every nonempty leaf and interpolation placeholder in both languages', () => {
    const english = new Map(leaves(en))
    const spanish = new Map(leaves(es))

    expect([...spanish.keys()].sort()).toEqual([...english.keys()].sort())

    for (const [key, value] of english) {
      const translation = spanish.get(key) ?? ''

      expect(value.trim(), `en: ${key}`).not.toBe('')
      expect(translation.trim(), `es: ${key}`).not.toBe('')
      expect(placeholders(translation), key).toEqual(placeholders(value))
    }
  })
})

describe('language preference', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test.each([
    [{ language: 'en', languages: ['fr', 'ES-mx', 'en-US'] }, 'es'],
    [{ language: 'es', languages: ['en-GB', 'es'] }, 'en'],
    [{ language: 'es', languages: ['est', 'fr-FR'] }, 'en'],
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
    const onBoot = vi.fn(() => {
      return document.documentElement.lang
    })

    document.documentElement.lang = 'en'
    vi.stubGlobal('navigator', { languages: ['fr-FR', 'es-MX'] })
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
    }
  })
})

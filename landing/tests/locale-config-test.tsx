/// <reference types="vitest/jsdom" />
import { readFileSync } from 'node:fs'

import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { describe, expect, test, vi } from 'vitest'

import { LanguageSwitcher } from '../src/components/language-switcher'
import { createLocale, LocaleContext } from '../src/i18n/locale'
import {
  DEFAULT_LOCALE,
  getAlternateLocales,
  LOCALE_METADATA,
  PRERENDER_ROUTES,
  resolveLocaleFromPathname,
  resolveLocaleTag,
  SUPPORTED_LOCALES,
} from '../src/i18n/locale-config'

describe('landing locale registry', () => {
  test('resolves exact and regional BCP-47 tags', () => {
    expect(resolveLocaleTag('en')).toBe('en')
    expect(resolveLocaleTag('es')).toBe('es')
    expect(resolveLocaleTag('es-MX')).toBe('es')
    expect(resolveLocaleTag('ES_419')).toBe('es')
    expect(resolveLocaleTag('en-GB')).toBe('en')
    expect(resolveLocaleTag('pt-BR')).toBe('pt-BR')
    expect(resolveLocaleTag('pt_pt')).toBe('pt-BR')
    expect(resolveLocaleTag('fr-CA')).toBe('fr')
    expect(resolveLocaleTag('de-AT')).toBe('de')
    expect(resolveLocaleTag('it-IT')).toBe('it')
    expect(resolveLocaleTag('pl')).toBe('pl')
    expect(resolveLocaleTag('tr-TR')).toBe('tr')
    expect(resolveLocaleTag('ko-KR')).toBe('ko')
    expect(resolveLocaleTag('ja-JP')).toBe('ja')
    expect(resolveLocaleTag('zh-TW')).toBe('zh-TW')
    expect(resolveLocaleTag('ru-RU')).toBe('ru')
    expect(resolveLocaleTag('sv-SE')).toBeNull()
    expect(resolveLocaleTag('')).toBeNull()
    expect(resolveLocaleTag(null)).toBeNull()
  })

  test('resolves locales from pathnames with or without trailing slash', () => {
    expect(resolveLocaleFromPathname('/')).toBe(DEFAULT_LOCALE)
    expect(resolveLocaleFromPathname('/es')).toBe('es')
    expect(resolveLocaleFromPathname('/es/')).toBe('es')
    expect(resolveLocaleFromPathname('/ES/')).toBe('es')
    expect(resolveLocaleFromPathname('/pt-br')).toBe('pt-BR')
    expect(resolveLocaleFromPathname('/pt-br/')).toBe('pt-BR')
    expect(resolveLocaleFromPathname('/PT-BR/')).toBe('pt-BR')
    expect(resolveLocaleFromPathname('/fr/')).toBe('fr')
    expect(resolveLocaleFromPathname('/de/')).toBe('de')
    expect(resolveLocaleFromPathname('/it/')).toBe('it')
    expect(resolveLocaleFromPathname('/pl/')).toBe('pl')
    expect(resolveLocaleFromPathname('/tr/')).toBe('tr')
    expect(resolveLocaleFromPathname('/ko/')).toBe('ko')
    expect(resolveLocaleFromPathname('/ja/')).toBe('ja')
    expect(resolveLocaleFromPathname('/zh-tw')).toBe('zh-TW')
    expect(resolveLocaleFromPathname('/zh-tw/')).toBe('zh-TW')
    expect(resolveLocaleFromPathname('/ru/')).toBe('ru')
    expect(resolveLocaleFromPathname('/unknown/')).toBe(DEFAULT_LOCALE)
  })

  test('exposes alternate locales for every supported locale', () => {
    for (const code of SUPPORTED_LOCALES) {
      const alternates = getAlternateLocales(code)

      expect(
        alternates.map((item) => {
          return item.code
        }),
      ).not.toContain(code)

      expect(alternates).toHaveLength(PRERENDER_ROUTES.length - 1)
    }
  })

  test('generates sitemap.xml with hreflang links for all prerendered locales', () => {
    const sitemap = readFileSync('dist/client/sitemap.xml', 'utf8')

    for (const route of PRERENDER_ROUTES) {
      expect(sitemap).toContain(`<loc>https://shoma.lol${route.path}</loc>`)
      expect(sitemap).toContain(`hreflang="${route.hreflang}" href="https://shoma.lol${route.path}"`)
    }

    expect(sitemap).toContain(`hreflang="x-default" href="https://shoma.lol${LOCALE_METADATA[DEFAULT_LOCALE].path}"`)
  })
})

describe('LanguageSwitcher scaling', () => {
  test('renders inline buttons when there are 3 or fewer locales', () => {
    const root = document.createElement('div')
    const onSelect = vi.fn()
    const fewLocales = [
      { code: 'en', hreflang: 'en', nativeName: 'English', shortLabel: 'EN' },
      { code: 'es', hreflang: 'es', nativeName: 'Español', shortLabel: 'ES' },
    ]
    const dispose = render(() => {
      return (
        <LocaleContext value={createLocale()}>
          <LanguageSwitcher label="Language" options={fewLocales} selectedCode="en" onSelect={onSelect} />
        </LocaleContext>
      )
    }, root)

    try {
      flush()
      expect(root.querySelector('[role="group"]')).not.toBeNull()
      expect(root.querySelector('button[aria-haspopup="listbox"]')).toBeNull()

      const spanish = root.querySelector('button[lang="es"]')

      expect(spanish).not.toBeNull()
      spanish?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      expect(onSelect).toHaveBeenCalledWith('es')
    } finally {
      dispose()
    }
  })

  test('switches to an accessible dropdown menu when there are 4 or more locales', () => {
    const root = document.createElement('div')
    const onSelect = vi.fn()
    const manyLocales = [
      { code: 'en', hreflang: 'en', nativeName: 'English', shortLabel: 'EN' },
      { code: 'es', hreflang: 'es', nativeName: 'Español', shortLabel: 'ES' },
      { code: 'pt-BR', hreflang: 'pt-BR', nativeName: 'Português (BR)', shortLabel: 'PT' },
      { code: 'ko', hreflang: 'ko', nativeName: '한국어', shortLabel: 'KO' },
    ]
    const dispose = render(() => {
      return (
        <LocaleContext value={createLocale()}>
          <LanguageSwitcher label="Language" options={manyLocales} selectedCode="en" onSelect={onSelect} />
        </LocaleContext>
      )
    }, root)

    try {
      flush()

      const trigger = root.querySelector('button[aria-haspopup="listbox"]')

      expect(trigger).not.toBeNull()
      expect(trigger?.getAttribute('aria-expanded')).toBe('false')
      expect(root.querySelector('[role="listbox"]')).toBeNull()

      trigger?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      flush()
      expect(trigger?.getAttribute('aria-expanded')).toBe('true')
      expect(root.querySelectorAll('[role="option"]')).toHaveLength(4)

      const korean = root.querySelector('button[lang="ko"]')

      korean?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      flush()
      expect(onSelect).toHaveBeenCalledWith('ko')
      expect(root.querySelector('[role="listbox"]')).toBeNull()
    } finally {
      dispose()
    }
  })
})

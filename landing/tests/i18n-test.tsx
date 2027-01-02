import { flush } from 'solid-js'

import { cleanup, fireEvent, screen } from '@solidjs/testing-library'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { de } from '../src/i18n/de'
import { en } from '../src/i18n/en'
import { es } from '../src/i18n/es'
import { fr } from '../src/i18n/fr'
import { it as itCopy } from '../src/i18n/it'
import { ja } from '../src/i18n/ja'
import { ko } from '../src/i18n/ko'
import { LOCALE_METADATA } from '../src/i18n/locale-config'
import { pl } from '../src/i18n/pl'
import { ptBr } from '../src/i18n/pt-br'
import { ru } from '../src/i18n/ru'
import { tr } from '../src/i18n/tr'
import { zhTw } from '../src/i18n/zh-tw'

import { renderLandingPage } from './render-localized'

import type { LandingMessages, Locale } from '../src/i18n/i18n-types'

const allDictionaries: readonly LandingMessages[] = [de, en, es, fr, itCopy, ja, ko, pl, ptBr, ru, tr, zhTw]

const storageKey = 'shoma.landing.locale'

beforeEach(() => {
  vi.spyOn(console, 'warn')
  vi.spyOn(console, 'error')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  expect(console.warn).not.toHaveBeenCalled()
  expect(console.error).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  history.replaceState(null, '', '/')
  localStorage.removeItem(storageKey)
})

function shape(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(shape)
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => {
        return [key, shape(child)]
      }),
    )
  }

  expect(value).toEqual(expect.stringMatching(/\S/))

  return 'string'
}

it('has matching keys, array lengths and non-empty copy in every dictionary', () => {
  const baseline = shape(en)

  for (const dictionary of allDictionaries) {
    expect(shape(dictionary), dictionary.locale).toStrictEqual(baseline)
  }
})

function page() {
  renderLandingPage()
  flush()
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
  flush()
}

function selectLanguage(code: Locale) {
  const trigger = document.querySelector('button[aria-haspopup="listbox"]')

  if (!(trigger instanceof HTMLButtonElement)) {
    throw new Error('Expected language dropdown trigger')
  }

  fireEvent.click(trigger)
  flush()

  const option = document.querySelector(`button[role="option"][lang="${LOCALE_METADATA[code].hreflang}"]`)

  if (!(option instanceof HTMLButtonElement)) {
    throw new Error(`Expected language option for ${code}`)
  }

  fireEvent.click(option)
  flush()
}

it.each([
  { copy: en, path: '/', saved: 'es' },
  { copy: es, path: '/es', saved: 'en' },
  { copy: es, path: '/es/', saved: 'en' },
  { copy: ptBr, path: '/pt-br/', saved: 'en' },
  { copy: fr, path: '/fr/', saved: 'en' },
  { copy: ko, path: '/ko/', saved: 'en' },
  { copy: zhTw, path: '/zh-tw/', saved: 'en' },
  { copy: en, path: '/?lang=sv', saved: 'es' },
])('uses the route at $path even when preferences differ', ({ path, saved, copy }) => {
  history.replaceState(null, '', path)
  localStorage.setItem(storageKey, saved)
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([saved])
  page()
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(copy.hero.title)
})

it.each([
  { copy: es, path: '/?lang=es&ref=test#faq', target: '/es/?ref=test#faq' },
  { copy: ptBr, path: '/?lang=pt-BR&ref=test#faq', target: '/pt-br/?ref=test#faq' },
  { copy: en, path: '/es/?lang=en&ref=test#faq', target: '/?ref=test#faq' },
])('replaces the legacy language link $path once settled', ({ path, target, copy }) => {
  history.replaceState(null, '', path)

  const { length } = history

  page()
  expect(location.pathname + location.search + location.hash).toBe(target)
  expect(history.length).toBe(length)
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(copy.hero.title)
})

it('follows browser history without pushing another entry', () => {
  page()
  selectLanguage('es')

  const { length } = history

  for (const [path, copy] of [
    ['/', en],
    ['/es/', es],
    ['/pt-br/', ptBr],
  ] as const) {
    history.replaceState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
    flush()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(copy.hero.title)
    expect(history.length).toBe(length)
  }
})

it('still switches when storage is blocked', () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError')
  })

  page()
  selectLanguage('es')
  expect(location.pathname).toBe('/es/')
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(es.hero.title)
})

it('switches every section across locales', () => {
  page()

  for (const copy of [es, ptBr, fr, de, itCopy, pl, tr, ko, ja, zhTw, ru, en] as const) {
    const { locale } = copy
    const meta = LOCALE_METADATA[locale]

    selectLanguage(locale)
    expect(location.pathname).toBe(meta.path)
    expect(localStorage.getItem(storageKey)).toBe(locale)

    const trigger = screen.getByRole('button', { name: copy.header.language })

    expect(trigger.textContent).toBe(meta.shortLabel)
    expect(screen.getByRole('link', { name: copy.header.download }).getAttribute('href')).toBe('#download')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(copy.hero.title)
    expect(screen.getByText(copy.conduit.code)).toBeDefined()
    expect(screen.getByRole('button', { name: copy.loom.accept })).toBeDefined()
    expect(screen.getByRole('button', { name: copy.loom.find })).toBeDefined()

    expect(screen.getByRole('tablist', { name: copy.walkthrough.label }).textContent).toContain(
      copy.walkthrough.chapters[3].title,
    )

    expect(screen.getByText(copy.architecture.features[5].title)).toBeDefined()
    expect(screen.getByRole('link', { name: copy.download.windows })).toBeDefined()
    expect(screen.getByRole('link', { name: copy.download.securityWarning }).getAttribute('href')).toBe('#faq')
    expect(screen.getByRole('button', { expanded: true, name: copy.faq.entries[0].question })).toBeDefined()
    expect(screen.getByRole('contentinfo').textContent).toContain(copy.footer.disclaimer)
  }
})

it('retains the pinned section, open FAQ and query parameters through a language change', () => {
  history.replaceState(null, '', '/?lang=en&ref=test')
  page()
  screen.getByRole('region', { name: en.faq.title }).scrollIntoView = vi.fn()
  fireEvent.click(screen.getByRole('link', { name: en.header.faq }))
  press(en.faq.entries[3].question)
  selectLanguage('es')
  expect(location.pathname).toBe('/es/')
  expect(location.search).toBe('?ref=test')
  expect(location.hash).toBe('#faq')
  expect(screen.getByRole('link', { current: 'location', name: es.header.faq })).toBeDefined()
  expect(screen.getByRole('button', { expanded: true, name: es.faq.entries[3].question })).toBeDefined()
})

it('translates active Conduit feedback, settings and devices without resetting the preview', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } })
  page()
  press('Settings')
  press('Copy code')
  await vi.advanceTimersByTimeAsync(0)
  selectLanguage('es')
  expect(screen.getByRole('status').textContent).toBe(es.conduit.language)
  expect(screen.getByRole('button', { name: '¡Copiado!' })).toBeDefined()
  vi.advanceTimersByTime(2000)
  flush()
  expect(screen.getByRole('button', { name: 'Copiar código' })).toBeDefined()
  press('Dispositivos')
  expect(screen.getByRole('status').textContent).toBe(es.conduit.linked)
  fireEvent.keyDown(screen.getByRole('button', { name: 'Cerrar' }), { key: 'Escape' })
  flush()
  expect(document.activeElement?.textContent).toBe('Dispositivos')
})

it('preserves an open chat, role choices and elapsed queue time', () => {
  vi.useFakeTimers()
  page()
  press('Primary role: Mid')
  press('Party chat')
  selectLanguage('es')
  expect(screen.getByText(es.loom.chat[0])).toBeDefined()
  expect(screen.getByRole('button', { name: 'Posición principal: Jungla' })).toBeDefined()
  press('Chat del grupo')
  press('Buscar partida')
  vi.advanceTimersByTime(3200)
  selectLanguage('en')
  expect(screen.getByRole('timer').textContent).toContain('00:03')
  press('Quit')
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps the champion, search term and lane filter when translating champ select', () => {
  page()
  press('Accept')
  press('Filter champions by position')
  press('Jungle')
  press('Vi')
  fireEvent.input(screen.getByRole('textbox'), { target: { value: 'vi' } })
  flush()
  selectLanguage('es')

  const search = screen.getByRole('textbox', { name: es.loom.searchLabel })

  expect(search.getAttribute('placeholder')).toBe('Buscar · Jungla')
  expect(search).toHaveProperty('value', 'vi')
  expect(screen.getByRole('button', { name: 'Ocultar equipos' })).toBeDefined()
  press('Fijar Vi')
  selectLanguage('en')
  expect(screen.getByRole('button', { name: 'Locked · Vi' }).hasAttribute('disabled')).toBe(true)
})

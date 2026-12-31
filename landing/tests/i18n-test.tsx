import { flush } from 'solid-js'

import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { en } from '../src/i18n/en'
import { es } from '../src/i18n/es'
import { resolveInitialLocale, setLocale } from '../src/i18n/locale'
import { LandingPage } from '../src/landing-page'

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
  setLocale('en')
  flush()
  localStorage.removeItem(storageKey)
  document.head.querySelector('meta[name="description"]')?.remove()
  document.title = ''
  document.documentElement.lang = 'en'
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
  expect(shape(es)).toStrictEqual(shape(en))
})

it.each([
  { expected: 'es', languages: ['en-US'], saved: 'en', search: '?lang=es' },
  { expected: 'en', languages: ['es-ES'], saved: 'es', search: '?lang=en' },
  { expected: 'es', languages: ['en'], saved: 'es', search: '?lang=fr' },
  { expected: 'en', languages: ['es-MX'], saved: 'en', search: '' },
  { expected: 'es', languages: ['fr', 'ES-419'], saved: 'invalid', search: '' },
  { expected: 'es', languages: [], saved: null, search: '' },
  { expected: 'en', languages: ['esu'], saved: null, search: '' },
  { expected: 'en', languages: ['fr-CA', 'it'], saved: null, search: '' },
])('resolves $search, saved $saved and $languages to $expected', ({ expected, languages, saved, search }) => {
  history.replaceState(null, '', `/${search}`)
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages)
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(languages[0] ?? 'es-CR')

  if (saved) {
    localStorage.setItem(storageKey, saved)
  }

  expect(resolveInitialLocale()).toBe(expected)
})

function page() {
  const description = document.createElement('meta')

  description.name = 'description'
  document.head.append(description)

  render(() => {
    return <LandingPage />
  })

  flush()

  return description
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
  flush()
}

it('uses browser preferences and still switches when storage is blocked', () => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US'])
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('es-AR')

  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('Blocked', 'SecurityError')
  })

  expect(resolveInitialLocale()).toBe('es')
  page()
  press('ES')
  expect(document.documentElement.lang).toBe('es')
})

it('sets initial metadata and switches every section in both directions', () => {
  const description = page()

  expect(document.title).toBe(en.meta.title)
  expect(description.content).toBe(en.meta.description)

  for (const [locale, copy] of [
    ['es', es],
    ['en', en],
  ] as const) {
    press(locale.toUpperCase())
    expect(document.documentElement.lang).toBe(locale)
    expect(document.title).toBe(copy.meta.title)
    expect(description.content).toBe(copy.meta.description)
    expect(localStorage.getItem(storageKey)).toBe(locale)

    const group = within(screen.getByRole('group', { name: copy.header.language }))

    expect(group.getByRole('button', { pressed: true }).textContent).toBe(locale.toUpperCase())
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
  press('ES')
  expect(location.search).toBe('?lang=es&ref=test')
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
  press('ES')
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
  press('ES')
  expect(screen.getByText(es.loom.chat[0])).toBeDefined()
  expect(screen.getByRole('button', { name: 'Posición principal: Jungla' })).toBeDefined()
  press('Chat del grupo')
  press('Buscar partida')
  vi.advanceTimersByTime(3200)
  press('EN')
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
  press('ES')

  const search = screen.getByRole('textbox', { name: es.loom.searchLabel })

  expect(search.getAttribute('placeholder')).toBe('Buscar · Jungla')
  expect(search).toHaveProperty('value', 'vi')
  expect(screen.getByRole('button', { name: 'Ocultar equipos' })).toBeDefined()
  press('Fijar Vi')
  press('EN')
  expect(screen.getByRole('button', { name: 'Locked · Vi' }).hasAttribute('disabled')).toBe(true)
})

/// <reference types="vitest/jsdom" />
import { readFileSync } from 'node:fs'

import { expect, test, vi } from 'vitest'

import { en } from '../src/i18n/en'
import { es } from '../src/i18n/es'

test('hydrates the Spanish document in place before applying a language override', async () => {
  const warn = vi.spyOn(console, 'warn')
  const error = vi.spyOn(console, 'error')

  history.replaceState(null, '', '/es/?lang=en&ref=test#faq')
  document.open()
  document.write(readFileSync('dist/client/es/index.html', 'utf8'))
  document.close()

  const heading = document.querySelector('main h1')
  const entry = document.querySelector('script[type="module"]')?.getAttribute('src')

  expect(heading?.textContent).toBe(es.hero.title)
  expect(entry).toMatch(/^\/assets\/.+\.js$/)
  // Inline scripts run in jsdom's window; Vitest imports modules in its own global scope.
  vi.stubGlobal('_$HY', Reflect.get(jsdom.window, '_$HY'))
  await import(/* @vite-ignore */ `../dist/client${entry}`)

  expect(document.querySelector('main h1')).toBe(heading)
  expect(heading?.textContent).toBe(en.hero.title)
  expect(document.documentElement.lang).toBe('en')
  expect(document.title).toBe(en.meta.title)
  expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(en.meta.description)
  expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://shoma.lol/')
  expect(document.querySelector('meta[property="og:locale"]')?.getAttribute('content')).toBe('en_US')
  expect(location.pathname + location.search + location.hash).toBe('/?ref=test#faq')
  expect(warn).not.toHaveBeenCalled()
  expect(error).not.toHaveBeenCalled()
})

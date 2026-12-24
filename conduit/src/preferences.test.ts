import { createElement } from 'react'

import { afterEach, expect, spyOn, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { useI18n } from './hooks/use-i18n'
import { useUpdater } from './hooks/use-updater'
import { readPreference, sharePreferences } from './preferences'

const { localStorage: storageBefore, navigator: navigatorBefore, window: windowBefore } = globalThis

afterEach(() => {
  Object.assign(globalThis, { navigator: navigatorBefore, window: windowBefore })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storageBefore, writable: true })
})

test('what the window changes reaches the app without a storage, with the names its command takes', async () => {
  const logged = spyOn(console, 'error').mockImplementation(() => {})
  const calls: unknown[] = []

  Object.assign(globalThis, {
    navigator: { language: 'en-US' },
    window: {
      __TAURI_INTERNALS__: {
        invoke: (command: string, { webview }: { webview: unknown }) => {
          calls.push([command, webview])

          return Promise.resolve(webview)
        },
      },
    },
  })

  // As a webview that doesn't let the page have one
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get: () => {
      throw new Error('synthetic: no storage')
    },
  })

  try {
    const changes: (() => void)[] = []

    function Window() {
      const { language, setLanguage } = useI18n()
      const { dismissUpdate } = useUpdater()

      changes.push(() => {
        setLanguage('fr')
        setLanguage('es')
        dismissUpdate('0.3.1')
      })

      return language
    }

    await sharePreferences()
    expect(renderToStaticMarkup(createElement(Window))).toBe('en')

    // Nothing was chosen by only opening it
    expect(calls).toEqual([['import_preferences', { dismissedVersion: null, language: null }]])

    changes[0]()
    await sharePreferences()

    expect(calls.at(-1)).toEqual([
      'import_preferences',
      {
        dismissedVersion: { at: expect.any(Number), value: '0.3.1' },
        language: { at: expect.any(Number), value: 'es' },
      },
    ])

    expect(renderToStaticMarkup(createElement(Window))).toBe('es')
    expect(readPreference('dismissedVersion')?.value).toBe('0.3.1')
  } finally {
    logged.mockRestore()
  }
})

import { getRequestEvent, isServer } from '@solidjs/web'
import { createContext, createMemo, createSignal, onSettled, useContext } from 'solid-js'

import { en } from './en'
import { es } from './es'
import { SUPPORTED_LOCALES } from './i18n-types'

import type { LandingMessages, Locale } from './i18n-types'

const dictionaries = { en, es } satisfies { [L in Locale]: LandingMessages<L> }

export const paths = { en: '/', es: '/es/' } as const
export const LocaleContext = createContext<ReturnType<typeof createLocale>>()

function routeLocale(pathname: string): Locale {
  return pathname === '/es' || pathname === paths.es ? 'es' : 'en'
}

export function createLocale() {
  const pathname = isServer ? new URL(getRequestEvent()?.request.url ?? 'https://shoma.lol/').pathname : location.pathname
  const [locale, updateLocale] = createSignal(routeLocale(pathname))
  const messages = createMemo<LandingMessages>(() => {
    return dictionaries[locale()]
  })

  function setLocale(language: Locale, replace = false) {
    const url = new URL(location.href)

    url.pathname = paths[language]
    url.searchParams.delete('lang')

    if (replace) {
      history.replaceState(history.state, '', url)
    } else if (url.href !== location.href) {
      history.pushState(history.state, '', url)
    }

    updateLocale(language)

    try {
      localStorage.setItem('shoma.landing.locale', language)
    } catch (error) {
      // Privacy settings and storage quotas must not block navigation.
      if (!(error instanceof DOMException)) {
        throw error
      }
    }
  }

  function sync() {
    const query = new URLSearchParams(location.search).get('lang')
    const override = SUPPORTED_LOCALES.find((language) => {
      return language === query
    })

    if (override) {
      setLocale(override, true)
    } else {
      updateLocale(routeLocale(location.pathname))
    }
  }

  onSettled(() => {
    sync()
    globalThis.addEventListener('popstate', sync)

    return () => {
      globalThis.removeEventListener('popstate', sync)
    }
  })

  return { locale, messages, setLocale }
}

export function useMessages() {
  return useContext(LocaleContext).messages
}

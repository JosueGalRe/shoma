import { getRequestEvent, isServer } from '@solidjs/web'
import { createContext, createMemo, createSignal, onSettled, useContext } from 'solid-js'

import { de } from './de'
import { en } from './en'
import { es } from './es'
import { fr } from './fr'
import { it } from './it'
import { ja } from './ja'
import { ko } from './ko'
import { LOCALE_METADATA, LOCALE_PATHS, resolveLocaleFromPathname, resolveLocaleTag } from './locale-config'
import { pl } from './pl'
import { ptBr } from './pt-br'
import { ru } from './ru'
import { tr } from './tr'
import { zhTw } from './zh-tw'

import type { LandingMessages, Locale } from './i18n-types'

const dictionaries = { de, en, es, fr, it, ja, ko, pl, 'pt-BR': ptBr, ru, tr, 'zh-TW': zhTw } satisfies {
  [L in Locale]: LandingMessages<L>
}

export const paths = LOCALE_PATHS
export const LocaleContext = createContext<ReturnType<typeof createLocale>>()

export function createLocale() {
  const pathname = isServer ? new URL(getRequestEvent()?.request.url ?? 'https://shoma.lol/').pathname : location.pathname
  const [locale, updateLocale] = createSignal(resolveLocaleFromPathname(pathname))
  const messages = createMemo<LandingMessages>(() => {
    return dictionaries[locale()]
  })

  function setLocale(language: Locale, replace = false) {
    const url = new URL(location.href)

    url.pathname = LOCALE_METADATA[language].path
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
    const override = resolveLocaleTag(query)

    if (override) {
      setLocale(override, true)
    } else {
      updateLocale(resolveLocaleFromPathname(location.pathname))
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

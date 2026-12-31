import { createEffect, createMemo, createSignal, onSettled } from 'solid-js'

import { en } from './en'
import { es } from './es'
import { SUPPORTED_LOCALES } from './i18n-types'

import type { LandingMessages, Locale } from './i18n-types'

const storageKey = 'shoma.landing.locale'

// Keep the initial pair synchronous. Further loaders can return import('./pt').then(...).
const loaders: { [L in Locale]: () => LandingMessages<L> | Promise<LandingMessages<L>> } = {
  en: () => {
    return en
  },
  es: () => {
    return es
  },
}

function supported(value: string | null) {
  return SUPPORTED_LOCALES.find((language) => {
    return language === value
  })
}

export function resolveInitialLocale(): Locale {
  const override = supported(new URLSearchParams(location.search).get('lang'))

  if (override) {
    return override
  }

  try {
    const saved = supported(localStorage.getItem(storageKey))

    if (saved) {
      return saved
    }
  } catch {
    // Storage can be unavailable in privacy-restricted browsers.
  }

  const languages = [...(navigator.languages ?? []), navigator.language]

  return languages.some((tag) => {
    return /^es(?:-|$)/i.test(tag)
  })
    ? 'es'
    : 'en'
}

const [locale, updateLocale] = createSignal(resolveInitialLocale())

export function useLocale() {
  return locale
}

export function useMessages() {
  return createMemo<LandingMessages>(() => {
    return loaders[locale()]()
  })
}

export function setLocale(language: Locale) {
  updateLocale(language)

  const url = new URL(location.href)

  if (url.searchParams.has('lang')) {
    url.searchParams.set('lang', language)
    history.replaceState(history.state, '', url)
  }

  try {
    localStorage.setItem(storageKey, language)
  } catch {
    // The in-memory selection still applies for this visit.
  }
}

export function useDocumentLocale() {
  const messages = useMessages()

  createEffect(messages, ({ locale: language, meta }) => {
    onSettled(() => {
      document.documentElement.lang = language
      document.title = meta.title

      for (const [key, value] of Object.entries(meta)) {
        const name = key === 'image' ? 'image:alt' : key
        const selector = `meta[name="${name}"], meta[property="og:${name}"], meta[name="twitter:${name}"]`

        for (const tag of document.querySelectorAll<HTMLMetaElement>(selector)) {
          tag.content = value
        }
      }
    })
  })
}

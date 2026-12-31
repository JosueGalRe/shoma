import { createSignal, runWithOwner } from 'solid-js'

import { i18n } from './config'
import { DEFAULT_LANGUAGE, matchSupportedLanguage } from './locales'

import type { LanguageCode, TranslationKey } from './i18n-types'
import type { TOptions } from 'i18next'

function toLanguageCode(value: string | undefined): LanguageCode {
  return matchSupportedLanguage(value) ?? DEFAULT_LANGUAGE
}

const [language, setLanguage] = runWithOwner(null, () => {
  return createSignal<LanguageCode>(toLanguageCode(i18n.resolvedLanguage ?? i18n.language))
})

i18n.on('languageChanged', (nextLanguage) => {
  setLanguage(toLanguageCode(nextLanguage))
})

export function currentLanguage(): LanguageCode {
  return language()
}

export function t(key: TranslationKey, options?: TOptions): string {
  // Subscribe the calling reactive scope so every translated string updates on language switch.
  language()

  return options ? i18n.t(key, options) : i18n.t(key)
}

export function useTranslation() {
  return {
    i18n,
    language,
    t,
  }
}

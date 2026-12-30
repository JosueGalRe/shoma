import { createSignal, runWithOwner } from 'solid-js'

import { i18n } from './config'

import type { TOptions } from 'i18next'

const [language, setLanguage] = runWithOwner(null, () => {
  return createSignal(i18n.resolvedLanguage ?? i18n.language)
})

i18n.on('languageChanged', (nextLanguage) => {
  setLanguage(nextLanguage)
})

export function t(key: string, options?: TOptions): string {
  // Subscribe the calling reactive scope so every translated string updates on language switch.
  language()

  return options ? i18n.t(key, options) : i18n.t(key)
}

export function useTranslation() {
  return {
    i18n,
    t,
  }
}

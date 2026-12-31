import i18next, { init, use } from 'i18next'

import { useSettingsStore } from '@/core/state/settings-store'

import {
  DEFAULT_LANGUAGE,
  LANGUAGE_METADATA,
  matchSupportedLanguage,
  resolveEffectiveLanguage,
  SUPPORTED_LANGUAGES,
} from './locales'
import en from './translations/en'

import type { LanguageCode } from './locales'
import type { BackendModule, Resource } from 'i18next'

const lazyTranslationBackend: BackendModule = {
  init: () => {},
  read(language, namespace, callback) {
    if (namespace !== 'translation') {
      callback(null, null)

      return
    }

    const matched = matchSupportedLanguage(language)

    if (!matched) {
      callback(new Error(`Unsupported language: ${language}`), null)

      return
    }

    void LANGUAGE_METADATA[matched]
      .load()
      .then((catalog) => {
        callback(null, catalog)
      })
      .catch((error: unknown) => {
        callback(error instanceof Error ? error : new Error(String(error)), null)
      })
  },
  type: 'backend',
}

function applyDocumentLocale(nextLanguage: string): void {
  if (typeof document === 'undefined') {
    return
  }

  const matched = matchSupportedLanguage(nextLanguage) ?? DEFAULT_LANGUAGE

  document.documentElement.lang = matched
  document.documentElement.dir = LANGUAGE_METADATA[matched].direction
}

const initialSettings = useSettingsStore.getState()
const initialLanguage: LanguageCode = resolveEffectiveLanguage({
  clientLanguage: initialSettings.lastClientLanguage,
  manualLanguage: initialSettings.language,
  priority: initialSettings.languagePriority,
})
const resources: Resource = {
  en: {
    translation: en,
  },
}

if (initialLanguage !== DEFAULT_LANGUAGE) {
  resources[initialLanguage] = {
    translation: await LANGUAGE_METADATA[initialLanguage].load(),
  }
}

applyDocumentLocale(initialLanguage)

i18next.on('languageChanged', (nextLanguage) => {
  applyDocumentLocale(nextLanguage)
})

use(lazyTranslationBackend)

await init({
  fallbackLng: DEFAULT_LANGUAGE,
  interpolation: {
    escapeValue: false,
  },
  lng: initialLanguage,
  load: 'currentOnly',
  partialBundledLanguages: true,
  resources,
  supportedLngs: [...SUPPORTED_LANGUAGES],
})

export const i18n = i18next

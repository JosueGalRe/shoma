import i18next, { init } from 'i18next'

import { useSettingsStore } from '@/core/state/settings-store'

import { resolveLanguage, supportedLanguages } from './config-utils'
import en from './translations/en'
import es from './translations/es'

const language = useSettingsStore.getState().language ?? resolveLanguage()

if (typeof document !== 'undefined') {
  document.documentElement.lang = language

  i18next.on('languageChanged', (nextLanguage) => {
    document.documentElement.lang = nextLanguage
  })
}

void init({
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
  lng: language,
  load: 'languageOnly',
  resources: {
    en: {
      translation: en,
    },
    es: {
      translation: es,
    },
  },
  supportedLngs: supportedLanguages,
})

export const i18n = i18next

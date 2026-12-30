import i18next, { init } from 'i18next'

import { useSettingsStore } from '@/core/state/settings-store'

import { resolveLanguage, supportedLanguages } from './config-utils'
import en from './translations/en'
import es from './translations/es'

i18next.on('languageChanged', (language) => {
  document.documentElement.lang = language
})

void init({
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
  lng: useSettingsStore.getState().language ?? resolveLanguage(),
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

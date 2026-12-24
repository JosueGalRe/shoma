import en from '../i18n/en.json'
import es from '../i18n/es.json'
import { readPreference } from '../preferences'

import type { Translations } from './use-i18n-types'

export const translations: Record<string, Translations> = { en, es }

export const APP_NAME = en['app.name']

export function getInitialLanguage(): string {
  const stored = readPreference('language')?.value

  if (stored && stored in translations) {
    return stored
  }

  const browserLang = navigator.language.split('-')[0].toLowerCase()

  return browserLang in translations ? browserLang : 'en'
}

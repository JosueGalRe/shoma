import type { LanguageCode } from './i18n-types'

export const supportedLanguages: LanguageCode[] = ['en', 'es']

export function resolveLanguage(): LanguageCode {
  if (typeof navigator === 'undefined' || !navigator) {
    return 'en'
  }

  const preferences: readonly string[] =
    Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language]

  for (const locale of preferences) {
    const [language] = typeof locale === 'string' ? locale.toLowerCase().split('-') : []

    if (language === 'en' || language === 'es') {
      return language
    }
  }

  return 'en'
}

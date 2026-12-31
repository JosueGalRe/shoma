export { i18n } from './config'
export type { LanguageCode, TranslationCatalog, TranslationKey } from './i18n-types'
export {
  DEFAULT_LANGUAGE,
  isSupportedLanguage,
  LANGUAGE_METADATA,
  matchSupportedLanguage,
  resolveBrowserLanguage,
  resolveCdragonLocale,
  resolveDdragonLocale,
  resolveEffectiveLanguage,
  resolveLanguage,
  SETTINGS_LANGUAGES,
  SUPPORTED_LANGUAGES,
} from './locales'
export type { LanguagePriority } from './locales'
export { currentLanguage, t, useTranslation } from './use-translation'

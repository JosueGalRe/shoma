import { resolveLanguage, SUPPORTED_LANGUAGES } from './locales'

import type { LanguageCode } from './locales'

export const supportedLanguages: LanguageCode[] = [...SUPPORTED_LANGUAGES]

export { resolveLanguage }

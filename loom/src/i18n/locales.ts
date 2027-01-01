import en from './translations/en'

import type { TranslationCatalog } from './i18n-types'

export const DEFAULT_LANGUAGE = 'en' as const

export const SUPPORTED_LANGUAGES = ['en', 'es', 'pt-BR', 'fr', 'de', 'it', 'pl', 'tr', 'ko', 'ja', 'zh-TW', 'ru'] as const
export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number]

export interface LanguageMetadata {
  readonly cdragonLocale: string
  readonly code: LanguageCode
  readonly ddragonLocale: string
  readonly direction: 'ltr' | 'rtl'
  readonly load: () => Promise<TranslationCatalog<typeof en>>
  readonly nativeName: string
  readonly settingsOrder: number
}

export const LANGUAGE_METADATA: Readonly<Record<LanguageCode, LanguageMetadata>> = {
  de: {
    cdragonLocale: 'de_de',
    code: 'de',
    ddragonLocale: 'de_DE',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/de')

      return module.default
    },
    nativeName: 'Deutsch',
    settingsOrder: 4,
  },
  en: {
    cdragonLocale: 'default',
    code: 'en',
    ddragonLocale: 'en_US',
    direction: 'ltr',
    load: () => {
      return Promise.resolve(en)
    },
    nativeName: 'English',
    settingsOrder: 1,
  },
  es: {
    cdragonLocale: 'es_mx',
    code: 'es',
    ddragonLocale: 'es_MX',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/es')

      return module.default
    },
    nativeName: 'Español',
    settingsOrder: 0,
  },
  fr: {
    cdragonLocale: 'fr_fr',
    code: 'fr',
    ddragonLocale: 'fr_FR',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/fr')

      return module.default
    },
    nativeName: 'Français',
    settingsOrder: 3,
  },
  it: {
    cdragonLocale: 'it_it',
    code: 'it',
    ddragonLocale: 'it_IT',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/it')

      return module.default
    },
    nativeName: 'Italiano',
    settingsOrder: 5,
  },
  ja: {
    cdragonLocale: 'ja_jp',
    code: 'ja',
    ddragonLocale: 'ja_JP',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/ja')

      return module.default
    },
    nativeName: '日本語',
    settingsOrder: 9,
  },
  ko: {
    cdragonLocale: 'ko_kr',
    code: 'ko',
    ddragonLocale: 'ko_KR',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/ko')

      return module.default
    },
    nativeName: '한국어',
    settingsOrder: 8,
  },
  pl: {
    cdragonLocale: 'pl_pl',
    code: 'pl',
    ddragonLocale: 'pl_PL',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/pl')

      return module.default
    },
    nativeName: 'Polski',
    settingsOrder: 6,
  },
  'pt-BR': {
    cdragonLocale: 'pt_br',
    code: 'pt-BR',
    ddragonLocale: 'pt_BR',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/pt-br')

      return module.default
    },
    nativeName: 'Português (BR)',
    settingsOrder: 2,
  },
  ru: {
    cdragonLocale: 'ru_ru',
    code: 'ru',
    ddragonLocale: 'ru_RU',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/ru')

      return module.default
    },
    nativeName: 'Русский',
    settingsOrder: 11,
  },
  tr: {
    cdragonLocale: 'tr_tr',
    code: 'tr',
    ddragonLocale: 'tr_TR',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/tr')

      return module.default
    },
    nativeName: 'Türkçe',
    settingsOrder: 7,
  },
  'zh-TW': {
    cdragonLocale: 'zh_tw',
    code: 'zh-TW',
    ddragonLocale: 'zh_TW',
    direction: 'ltr',
    load: async () => {
      const module = await import('./translations/zh-tw')

      return module.default
    },
    nativeName: '繁體中文',
    settingsOrder: 10,
  },
}

// The Figma lists Spanish first; new languages append by settingsOrder.
export const SETTINGS_LANGUAGES: readonly LanguageCode[] = [...SUPPORTED_LANGUAGES].toSorted((left, right) => {
  return LANGUAGE_METADATA[left].settingsOrder - LANGUAGE_METADATA[right].settingsOrder
})

function normalizeTag(tag: string): string {
  return tag.trim().replaceAll('_', '-').toLowerCase()
}

export function isSupportedLanguage(value: unknown): value is LanguageCode {
  return (
    typeof value === 'string' &&
    SUPPORTED_LANGUAGES.some((code) => {
      return code === value
    })
  )
}

export function matchSupportedLanguage(tag: unknown): LanguageCode | null {
  if (typeof tag !== 'string' || !tag.trim()) {
    return null
  }

  const normalized = normalizeTag(tag)
  const exact = SUPPORTED_LANGUAGES.find((code) => {
    return normalizeTag(code) === normalized
  })

  if (exact) {
    return exact
  }

  const [primary] = normalized.split('-')

  if (!primary) {
    return null
  }

  return (
    SUPPORTED_LANGUAGES.find((code) => {
      const [candidatePrimary] = normalizeTag(code).split('-')

      return candidatePrimary === primary
    }) ?? null
  )
}

export type LanguagePriority = 'browser-first' | 'client-first'

export function resolveBrowserLanguage(): LanguageCode | null {
  if (typeof navigator === 'undefined' || !navigator) {
    return null
  }

  const preferences: readonly unknown[] =
    Array.isArray(navigator.languages) && navigator.languages.length > 0 ? navigator.languages : [navigator.language]

  for (const locale of preferences) {
    const matched = matchSupportedLanguage(locale)

    if (matched) {
      return matched
    }
  }

  return null
}

export function resolveLanguage(): LanguageCode {
  return resolveBrowserLanguage() ?? DEFAULT_LANGUAGE
}

export function resolveEffectiveLanguage(options: {
  readonly browserLanguage?: LanguageCode | null
  readonly clientLanguage: LanguageCode | null
  readonly manualLanguage: LanguageCode | null
  readonly priority: LanguagePriority
}): LanguageCode {
  if (options.manualLanguage) {
    return options.manualLanguage
  }

  const browser = options.browserLanguage === undefined ? resolveBrowserLanguage() : options.browserLanguage

  if (options.priority === 'browser-first') {
    return browser ?? options.clientLanguage ?? DEFAULT_LANGUAGE
  }

  return options.clientLanguage ?? browser ?? DEFAULT_LANGUAGE
}

export function resolveDdragonLocale(language: string): string {
  if (typeof language !== 'string' || language.trim().length === 0) {
    return LANGUAGE_METADATA[DEFAULT_LANGUAGE].ddragonLocale
  }

  // Pass through already-qualified Riot Data Dragon tags (e.g. "ko_KR", "pt_BR") verbatim.
  if (/^[a-z]{2,3}_[A-Z]{2}$/u.test(language)) {
    return language
  }

  const matched = matchSupportedLanguage(language)

  if (matched) {
    return LANGUAGE_METADATA[matched].ddragonLocale
  }

  return language
}

export function resolveCdragonLocale(language: string): string {
  if (typeof language !== 'string' || language.trim().length === 0) {
    return LANGUAGE_METADATA[DEFAULT_LANGUAGE].cdragonLocale
  }

  const matched = matchSupportedLanguage(language)

  if (matched) {
    return LANGUAGE_METADATA[matched].cdragonLocale
  }

  const normalized = language.trim().replaceAll('-', '_').toLowerCase()

  if (normalized === 'default' || normalized === 'en_us') {
    return 'default'
  }

  if (/^[a-z]{2,3}_[a-z]{2}$/u.test(normalized)) {
    return normalized
  }

  return LANGUAGE_METADATA[DEFAULT_LANGUAGE].cdragonLocale
}

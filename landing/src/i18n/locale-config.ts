export const DEFAULT_LOCALE = 'en' as const

export const SUPPORTED_LOCALES = ['en', 'es', 'pt-BR', 'fr', 'de', 'it', 'pl', 'tr'] as const
export type Locale = (typeof SUPPORTED_LOCALES)[number]

export interface LocaleMeta {
  readonly code: Locale
  readonly direction: 'ltr' | 'rtl'
  readonly hreflang: string
  readonly nativeName: string
  readonly ogLocale: string
  readonly path: string
  readonly shortLabel: string
}

export const LOCALE_METADATA: Readonly<Record<Locale, LocaleMeta>> = {
  de: {
    code: 'de',
    direction: 'ltr',
    hreflang: 'de',
    nativeName: 'Deutsch',
    ogLocale: 'de_DE',
    path: '/de/',
    shortLabel: 'DE',
  },
  en: {
    code: 'en',
    direction: 'ltr',
    hreflang: 'en',
    nativeName: 'English',
    ogLocale: 'en_US',
    path: '/',
    shortLabel: 'EN',
  },
  es: {
    code: 'es',
    direction: 'ltr',
    hreflang: 'es',
    nativeName: 'Español',
    ogLocale: 'es_ES',
    path: '/es/',
    shortLabel: 'ES',
  },
  fr: {
    code: 'fr',
    direction: 'ltr',
    hreflang: 'fr',
    nativeName: 'Français',
    ogLocale: 'fr_FR',
    path: '/fr/',
    shortLabel: 'FR',
  },
  it: {
    code: 'it',
    direction: 'ltr',
    hreflang: 'it',
    nativeName: 'Italiano',
    ogLocale: 'it_IT',
    path: '/it/',
    shortLabel: 'IT',
  },
  pl: {
    code: 'pl',
    direction: 'ltr',
    hreflang: 'pl',
    nativeName: 'Polski',
    ogLocale: 'pl_PL',
    path: '/pl/',
    shortLabel: 'PL',
  },
  'pt-BR': {
    code: 'pt-BR',
    direction: 'ltr',
    hreflang: 'pt-BR',
    nativeName: 'Português (BR)',
    ogLocale: 'pt_BR',
    path: '/pt-br/',
    shortLabel: 'PT',
  },
  tr: {
    code: 'tr',
    direction: 'ltr',
    hreflang: 'tr',
    nativeName: 'Türkçe',
    ogLocale: 'tr_TR',
    path: '/tr/',
    shortLabel: 'TR',
  },
}

export const LOCALE_PATHS = {
  de: LOCALE_METADATA.de.path,
  en: LOCALE_METADATA.en.path,
  es: LOCALE_METADATA.es.path,
  fr: LOCALE_METADATA.fr.path,
  it: LOCALE_METADATA.it.path,
  pl: LOCALE_METADATA.pl.path,
  'pt-BR': LOCALE_METADATA['pt-BR'].path,
  tr: LOCALE_METADATA.tr.path,
} as const satisfies Readonly<Record<Locale, string>>

export const PRERENDER_ROUTES: readonly LocaleMeta[] = SUPPORTED_LOCALES.map((code) => {
  return LOCALE_METADATA[code]
})

function normalizeTag(tag: string): string {
  return tag.trim().replaceAll('_', '-').toLowerCase()
}

export function isSupportedLocale(value: unknown): value is Locale {
  return (
    typeof value === 'string' &&
    SUPPORTED_LOCALES.some((code) => {
      return code === value
    })
  )
}

export function resolveLocaleTag(tag: string | null | undefined): Locale | null {
  if (typeof tag !== 'string' || !tag.trim()) {
    return null
  }

  const normalized = normalizeTag(tag)
  const exact = SUPPORTED_LOCALES.find((code) => {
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
    SUPPORTED_LOCALES.find((code) => {
      const [candidatePrimary] = normalizeTag(code).split('-')

      return candidatePrimary === primary
    }) ?? null
  )
}

export function resolveLocaleFromPathname(pathname: string): Locale {
  const normalized = pathname.toLowerCase()
  const match = SUPPORTED_LOCALES.find((code) => {
    if (code === DEFAULT_LOCALE) {
      return false
    }

    const meta = LOCALE_METADATA[code]
    const withoutTrailingSlash = meta.path.endsWith('/') ? meta.path.slice(0, -1) : meta.path

    return normalized === withoutTrailingSlash || normalized === meta.path || normalized.startsWith(meta.path)
  })

  return match ?? DEFAULT_LOCALE
}

export function getAlternateLocales(current: Locale): readonly LocaleMeta[] {
  return PRERENDER_ROUTES.filter((meta) => {
    return meta.code !== current
  })
}

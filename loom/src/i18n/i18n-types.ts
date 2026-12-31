import type en from './translations/en'

export type LanguageCode = 'en' | 'es'

export type TranslationNode = string | { [key: string]: TranslationNode }

export type TranslationCatalog<T> = {
  [K in keyof T]: T[K] extends string ? string : TranslationCatalog<T[K]>
}

type LeafKey<K extends string> = K extends `${infer Base}_${'one' | 'other'}` ? K | Base : K

type TranslationKeys<T> = {
  [K in keyof T & string]: T[K] extends string ? LeafKey<K> : `${K}.${TranslationKeys<T[K]>}`
}[keyof T & string]

export type TranslationKey = TranslationKeys<typeof en>

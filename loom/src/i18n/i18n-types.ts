import type { LanguageCode } from './locales'
import type en from './translations/en'

export type { LanguageCode }

export type PluralSuffix = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'
export type ExtraPluralSuffix = Exclude<PluralSuffix, 'one' | 'other'>

export type TranslationNode = string | { [key: string]: TranslationNode }

type PluralBase<K extends string> = K extends `${infer Base}_${'one' | 'other'}` ? Base : never

type ExtraPluralKeys<T> = `${PluralBase<keyof T & string>}_${ExtraPluralSuffix}`

export type TranslationCatalog<T> = {
  [K in keyof T]: T[K] extends string ? string : TranslationCatalog<T[K]>
} & Partial<Record<ExtraPluralKeys<T>, string>>

type LeafKey<K extends string> = K extends `${infer Base}_${'one' | 'other'}` ? K | Base : K

type TranslationKeys<T> = {
  [K in keyof T & string]: T[K] extends string ? LeafKey<K> : `${K}.${TranslationKeys<T[K]>}`
}[keyof T & string]

export type TranslationKey = TranslationKeys<typeof en>

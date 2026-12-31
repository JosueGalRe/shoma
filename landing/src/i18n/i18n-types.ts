import type { en } from './en'

export const SUPPORTED_LOCALES = ['en', 'es'] as const
export type Locale = (typeof SUPPORTED_LOCALES)[number]

// Widen the copy but preserve every key and tuple length.
type Translation<T> = T extends string ? string : { readonly [K in keyof T]: Translation<T[K]> }

export interface LandingMessages<L extends Locale = Locale> extends Translation<typeof en> {
  readonly locale: L
}

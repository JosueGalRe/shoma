import { SUPPORTED_LOCALES } from './locale-config'

import type { en } from './en'
import type { Locale } from './locale-config'

export { SUPPORTED_LOCALES }
export type { Locale }

// Widen the copy but preserve every key and tuple length.
type Translation<T> = T extends string ? string : { readonly [K in keyof T]: Translation<T[K]> }

export interface LandingMessages<L extends Locale = Locale> extends Translation<typeof en> {
  readonly locale: L
}

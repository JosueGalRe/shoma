import type { TranslationKey } from '../hooks/use-i18n-types'

export interface TitleBarProps {
  /** Without it there's no button: the native window has its own settings */
  onToggleSettings?: () => void
  t: (key: TranslationKey) => string
}

import type { TranslationKey } from '@/i18n'

export type NotificationEvent =
  | 'honor-ready'
  | 'invite-received'
  | 'match-found'
  | 'ready-check'
  | 'your-turn-pick'
  | 'your-turn-ban'
  | 'low-timer'
  | 'queue-cancelled'

export interface NotificationTemplate {
  bodyKey: TranslationKey
  titleKey: TranslationKey
  vibrate?: number | number[]
}

export interface SystemNotificationOptions extends NotificationOptions {
  readonly actions?: readonly { readonly action: string; readonly title: string }[]
  readonly renotify?: boolean
  readonly vibrate?: number | number[]
}

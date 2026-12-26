import {
  closeExpiredNotifications,
  hasNotificationApi,
  notificationTemplates,
  playMatchFoundAudio,
  registerAudioUnlockListeners,
  showNotification,
  translateNotification,
  vibrate,
} from './notification-utils'

import type { NotificationEvent } from './notification-types'

registerAudioUnlockListeners()
void closeExpiredNotifications()

export { closeNotification, showNotification, vibrate } from './notification-utils'

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!hasNotificationApi()) {
    return 'denied'
  }

  if (Notification.permission !== 'default') {
    return Notification.permission
  }

  try {
    return await Notification.requestPermission()
  } catch {
    return 'denied'
  }
}

export function notify(event: NotificationEvent, data: Record<string, string> = {}, secondsLeft = 0): void {
  const template = notificationTemplates[event]
  const translated = translateNotification(event, data)

  showNotification(translated.title, { body: translated.body, tag: event }, secondsLeft || undefined)
  vibrate(template.vibrate)

  if (event === 'match-found') {
    playMatchFoundAudio()
  }
}

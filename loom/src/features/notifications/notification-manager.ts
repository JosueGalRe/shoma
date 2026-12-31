import {
  closeExpiredNotifications,
  hasNotificationApi,
  notificationTemplates,
  playMatchFoundAudio,
  registerAudioUnlockListeners,
  showEventNotification,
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
  showEventNotification(event, data, secondsLeft || undefined)
  vibrate(notificationTemplates[event].vibrate)

  if (event === 'match-found') {
    playMatchFoundAudio()
  }
}

import { i18n } from '@/i18n'
import { isRecord } from '@/lib/type-guards'

import type { NotificationEvent, NotificationTemplate, SystemNotificationOptions } from './notification-types'
import type { TranslationKey } from '@/i18n'

export const notificationTemplates: Record<NotificationEvent, NotificationTemplate> = {
  'honor-ready': {
    bodyKey: 'notifications.honorReady.body',
    titleKey: 'notifications.honorReady.title',
    vibrate: [120, 60, 120],
  },
  'invite-received': {
    bodyKey: 'notifications.inviteReceived.body',
    titleKey: 'notifications.inviteReceived.title',
    vibrate: [120, 60, 120],
  },
  'low-timer': { bodyKey: 'notifications.lowTimer.body', titleKey: 'notifications.lowTimer.title', vibrate: [50] },
  'match-found': {
    bodyKey: 'notifications.matchFound.body',
    titleKey: 'notifications.matchFound.title',
    vibrate: [500, 250, 500, 250, 500, 250, 500, 250],
  },
  'queue-cancelled': {
    bodyKey: 'notifications.queueCancelled.body',
    titleKey: 'notifications.queueCancelled.title',
    vibrate: [40],
  },
  'ready-check': {
    bodyKey: 'notifications.readyCheck.body',
    titleKey: 'notifications.readyCheck.title',
    vibrate: [200, 100, 200],
  },
  'your-turn-ban': { bodyKey: 'notifications.yourTurnBan.body', titleKey: 'notifications.yourTurnBan.title', vibrate: 100 },
  'your-turn-pick': { bodyKey: 'notifications.yourTurnPick.body', titleKey: 'notifications.yourTurnPick.title', vibrate: 100 },
}

let audioUnlocked = false
let audioUnlockListenersRegistered = false

export function isIOSDevice(): boolean {
  return typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent)
}

let queuePopAudio: HTMLAudioElement | null = null

function getQueuePopAudio(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') {
    return null
  }

  queuePopAudio ??= new Audio('/queue-pop.mp3')

  return queuePopAudio
}

export function unlockAudio(): void {
  if (audioUnlocked) {
    return
  }

  const audio = getQueuePopAudio()

  if (!audio) {
    return
  }

  // IOS requires unlocking the exact element that will later play: a muted
  // Play/pause inside the user gesture marks it as user-activated.
  audioUnlocked = true
  audio.muted = true

  void audio
    .play()
    .then(() => {
      audio.pause()
      audio.currentTime = 0
      audio.muted = false
    })
    .catch(() => {
      audio.muted = false
    })
}

export function registerAudioUnlockListeners(): void {
  if (audioUnlockListenersRegistered || typeof document === 'undefined') {
    return
  }

  document.addEventListener('click', unlockAudio, { once: true })
  document.addEventListener('touchstart', unlockAudio, { once: true, passive: true })
  audioUnlockListenersRegistered = true
}

export function playMatchFoundAudio(): void {
  const audio = getQueuePopAudio()

  if (!audio || (isIOSDevice() && !audioUnlocked)) {
    return
  }

  audio.currentTime = 0

  void audio.play().catch(() => {})
}

export function hasNotificationApi(): boolean {
  return typeof Notification !== 'undefined'
}

export function hasVibrateApi(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'
}

export function canVibrate(): boolean {
  return (typeof document === 'undefined' || !document.hidden) && hasVibrateApi()
}

// Until when it may matter if nothing takes it down before
const DEFAULT_LIFETIME_SECONDS = 60

// How to close the last one of each kind (the tag it was asked with) that this page showed
const closeByKind = new Map<string, () => void>()

// Chrome on Android only shows notifications through the service worker: its Notification constructor throws. Not
// `ready`, which never settles without a worker (the dev server)
async function readServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  try {
    return await navigator.serviceWorker.getRegistration()
  } catch {
    return undefined
  }
}

async function closeWorkerNotifications(tag: string): Promise<void> {
  const registration = await readServiceWorkerRegistration()
  const notifications = (await registration?.getNotifications({ tag })) ?? []

  notifications.forEach((notification) => {
    notification.close()
  })
}

// Each has a tag of its own: with the same one, the browser would put a late one, or another tab's, in its place
export function showNotification(
  title: string,
  options: SystemNotificationOptions = {},
  lifetimeSeconds = DEFAULT_LIFETIME_SECONDS,
): void {
  if (!hasNotificationApi()) {
    return
  }

  if (Notification.permission !== 'granted') {
    return
  }

  // The page constructor rejects worker actions, even when falling back after a failed showNotification.
  const { actions, renotify = true, vibrate: pattern, ...pageOptions } = options
  const kind = options.tag ?? title
  const timestamp = Date.now()
  const tag = `${kind}:${timestamp}-${Math.random()}`
  const expiresAt = timestamp + lifetimeSeconds * 1000
  const ownOptions = { badge: '/badge-96.png', icon: '/icon-192.png', timestamp, ...pageOptions, data: { expiresAt }, tag }
  let isClosed = false
  let pageNotification: Notification | undefined

  function close(): void {
    isClosed = true
    clearTimeout(timer)
    pageNotification?.close()
    closeWorkerNotifications(tag).catch(() => {})
  }

  // A background tab's timers run late
  function isOver(): boolean {
    return isClosed || Date.now() >= expiresAt
  }

  async function show(): Promise<void> {
    const registration = await readServiceWorkerRegistration()

    if (registration && !isOver()) {
      try {
        const workerOptions = { ...ownOptions, actions, renotify, vibrate: pattern }

        await registration.showNotification(title, workerOptions)

        if (isOver()) {
          close()
        }

        return
      } catch {
        // No active worker yet: the page shows it itself, where the browser lets it
      }
    }

    if (!isOver()) {
      pageNotification = new Notification(title, ownOptions)
    }
  }

  const timer = setTimeout(close, lifetimeSeconds * 1000)

  closeNotification(kind)
  closeByKind.set(kind, close)
  // Notifications are an extra: a failure stays here
  show().catch(() => {})
}

// Takes down what no longer applies, so it isn't left in the tray
export function closeNotification(kind: string): void {
  closeByKind.get(kind)?.()
  closeByKind.delete(kind)
}

// Takes down the ones a page closed or reloaded left behind, each once its time is over: until then it may be another tab's
export async function closeExpiredNotifications(): Promise<void> {
  try {
    const registration = await readServiceWorkerRegistration()
    const notifications = (await registration?.getNotifications()) ?? []
    const now = Date.now()
    let nextExpiry = Infinity

    notifications.forEach((notification) => {
      const expiresAt: unknown = isRecord(notification.data) ? notification.data.expiresAt : undefined

      if (typeof expiresAt !== 'number') {
        return
      }

      if (expiresAt <= now) {
        notification.close()
      } else {
        nextExpiry = Math.min(nextExpiry, expiresAt)
      }
    })

    if (nextExpiry !== Infinity) {
      setTimeout(closeExpiredNotifications, nextExpiry - now)
    }
  } catch {
    // They stay until the next time
  }
}

export function vibrate(pattern: number | number[] = 80): void {
  if (!canVibrate()) {
    return
  }

  try {
    navigator.vibrate?.(pattern)
  } catch {
    return
  }
}

// System notifications snapshot the language at dispatch, including inside Solid effect callbacks.
function notificationText(key: TranslationKey, data: Record<string, string> = {}): string {
  return i18n.t(key, data)
}

export function translateNotification(
  event: NotificationEvent,
  data: Record<string, string> = {},
): { body: string; title: string } {
  const template = notificationTemplates[event]

  return {
    body: notificationText(template.bodyKey, data),
    title: notificationText(template.titleKey, data),
  }
}

export function showEventNotification(event: NotificationEvent, data: Record<string, string>, secondsLeft?: number): void {
  const { body, title } = translateNotification(event, data)
  const readyCheck = event === 'match-found' || event === 'ready-check'
  const actions = readyCheck
    ? [
        { action: 'ready-check-accept', title: notificationText('readyCheck.accept') },
        { action: 'ready-check-decline', title: notificationText('readyCheck.decline') },
      ]
    : undefined

  showNotification(
    title,
    {
      actions,
      body,
      requireInteraction: readyCheck || event === 'your-turn-ban' || event === 'your-turn-pick',
      tag: event,
      vibrate: notificationTemplates[event].vibrate,
    },
    secondsLeft,
  )
}

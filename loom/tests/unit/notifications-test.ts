import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { createQueuePopFeedbackTracker } from '../../src/features/feedback/queue-pop-feedback-utils'
import { closeNotification, notify, vibrate } from '../../src/features/notifications/notification-manager'
import { i18n } from '../../src/i18n'

class NotificationMock {
  static permission: NotificationPermission = 'granted'
  static requests: { options?: NotificationOptions; title: string }[] = []

  constructor(title: string, options?: NotificationOptions) {
    NotificationMock.requests.push({ options, title })
  }

  static async requestPermission(): Promise<NotificationPermission> {
    return 'granted'
  }

  close() {}
}

const originalNotification = globalThis.Notification
const originalNavigator = globalThis.navigator

beforeEach(async () => {
  NotificationMock.requests = []
  Object.defineProperty(globalThis, 'Notification', { configurable: true, value: NotificationMock })

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { vibrate: () => {return undefined} },
  })

  await i18n.changeLanguage('en')
})

afterEach(() => {
  closeNotification('invite-received')
  closeNotification('ready-check')
  vi.restoreAllMocks()
  vi.useRealTimers()
  Object.defineProperty(globalThis, 'Notification', { configurable: true, value: originalNotification })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: originalNavigator })
})

describe('notification manager', () => {
  test('maps invite notifications to translated content', async () => {
    notify('invite-received', { inviterName: 'Ahri' })

    await vi.waitFor(() => {
      expect(NotificationMock.requests).toMatchObject([{ options: { body: 'Ahri sent you an invite.' }, title: 'Invite received' }])
    })
  })

  test('uses the ready-check vibration pattern', () => {
    const patterns: (number | number[])[] = []

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { vibrate: (pattern: number | number[]) => {return patterns.push(pattern)} },
    })

    notify('ready-check')
    vibrate([200, 100, 200])

    expect(patterns).toEqual([
      [200, 100, 200],
      [200, 100, 200],
    ])
  })
})

describe('native notifications', () => {
  const showNotification = vi.fn(async (_title: string, _options: NotificationOptions) => {})

  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    showNotification.mockReset()
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        async getRegistration() {
          return {
            async getNotifications() {
              return []
            },
            showNotification,
          }
        },
      },
    })
  })

  afterEach(() => {
    closeNotification('match-found')
    closeNotification('your-turn-pick')
    closeNotification('your-turn-ban')
    closeNotification('low-timer')
  })

  test('a queue pop sends a branded, actionable worker notification while hidden', async () => {
    const tracker = createQueuePopFeedbackTracker()
    const now = Date.now()

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    tracker.handlePhase('Matchmaking')
    tracker.handlePhase('ReadyCheck')
    await vi.advanceTimersByTimeAsync(0)

    expect(showNotification).toHaveBeenCalledTimes(1)
    expect(showNotification.mock.calls[0]?.[1]).toMatchObject({
      actions: [
        { action: 'ready-check-accept', title: 'Accept' },
        { action: 'ready-check-decline', title: 'Decline' },
      ],
      badge: '/badge-96.png',
      data: { expiresAt: now + 15_000 },
      icon: '/icon-192.png',
      renotify: true,
      requireInteraction: true,
      tag: expect.stringMatching(/^match-found:/),
      timestamp: now,
      vibrate: [500, 250, 500, 250, 500, 250, 500, 250],
    })
  })

  test('localizes ready check actions in the current language', async () => {
    await i18n.changeLanguage('es')
    notify('ready-check')
    await vi.advanceTimersByTimeAsync(0)

    expect(showNotification.mock.calls[0]?.[1]).toMatchObject({
      actions: [
        { action: 'ready-check-accept', title: 'Aceptar' },
        { action: 'ready-check-decline', title: 'Rechazar' },
      ],
      requireInteraction: true,
      vibrate: [200, 100, 200],
    })
  })

  test.each([
    ['your-turn-ban', true, 100],
    ['your-turn-pick', true, 100],
    ['low-timer', false, [50]],
  ] as const)('%s uses its own vibration and urgency without ready check actions', async (event, requireInteraction, pattern) => {
    notify(event)
    await vi.advanceTimersByTimeAsync(0)

    const options = showNotification.mock.calls[0]?.[1]

    expect(options).toMatchObject({ renotify: true, requireInteraction, vibrate: pattern })
    expect(options).not.toHaveProperty('actions', expect.anything())
  })

  test('keeps the branding but strips worker options when the worker rejects the notification', async () => {
    showNotification.mockRejectedValueOnce(new TypeError('Inactive worker'))
    notify('ready-check')
    await vi.advanceTimersByTimeAsync(0)

    const options = NotificationMock.requests[0]?.options

    expect(options).toMatchObject({ badge: '/badge-96.png', icon: '/icon-192.png', timestamp: Date.now() })
    expect(options).not.toHaveProperty('actions')
    expect(options).not.toHaveProperty('renotify')
    expect(options).not.toHaveProperty('vibrate')
  })
})

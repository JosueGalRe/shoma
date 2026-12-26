import { act } from 'react'

import { LcuPaths } from '@shoma/protocol-contract'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { createLcuQueryOptions, gameflowPhaseDescriptor } from '@/core/lcu/queries'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { TurnNotifications } from '@/features/champ-select/components/turn-notifications'
import { useQueuePopFeedback } from '@/features/feedback/queue-pop-feedback'
import { requestNotificationPermission } from '@/features/notifications/notification-manager'
import { useQueue } from '@/features/queue/use-queue'
import { i18n } from '@/i18n/config'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'
import { useQuery } from '@tanstack/react-query'

const play = vi.fn(async () => {})
const vibrate = vi.fn(() => {
  return true
})
const pageNotification = vi.fn()

let permission: NotificationPermission
let tray: { close: () => void; data: unknown; tag: string | undefined }[] = []
let shown: (string | undefined)[] = []
let transport: MockLcuTransport
let root: Root | null = null

// Each notification has a tag of its own, after its kind
function readKind(tag: string | undefined): string | undefined {
  return tag?.split(':')[0]
}

const registration = {
  getNotifications: vi.fn(async ({ tag }: { tag?: string } = {}) => {
    return tray.filter((notification) => {
      return tag === undefined || notification.tag === tag
    })
  }),
  showNotification: vi.fn(async (_title: string, { data, tag }: NotificationOptions) => {
    const notification = {
      data: data,
      close: () => {
        tray = tray.filter((other) => {
          return other !== notification
        })
      },
      tag,
    }

    shown.push(readKind(tag))
    tray.push(notification)
  }),
}
const getRegistration = vi.fn(async (): Promise<unknown> => {
  return registration
})

// Chrome on Android: the constructor exists and always throws
class AndroidNotification {
  static get permission() {
    return permission
  }

  constructor(title: string) {
    pageNotification(title)
    throw new TypeError("Failed to construct 'Notification': Illegal constructor.")
  }
}

function Screens() {
  const phase = useQuery(createLcuQueryOptions(gameflowPhaseDescriptor, useSharedLCUTransport())).data ?? null

  useQueue()
  useQueuePopFeedback(phase)

  return (
    <>
      <TurnNotifications />
      <button type="button">Accept</button>
    </>
  )
}

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return transport
    },
  }
})

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 20)
    })
  })
}

async function emit(path: string, content: unknown): Promise<void> {
  await act(async () => {
    transport.emitUpdate(path, content)
  })
  await settle()
}

function readTray() {
  return tray.map(({ tag }) => {
    return readKind(tag)
  })
}

function createSession(type: 'ban' | 'pick' | null, seconds = 30) {
  return {
    actions: type ? [[{ actorCellId: 0, championId: 0, completed: false, id: type === 'ban' ? 1 : 2, isInProgress: true, type }]] : [],
    localPlayerCellId: 0,
    myTeam: [{ cellId: 0, championId: 0 }],
    theirTeam: [],
    timer: { adjustedTimeLeftInPhase: seconds * 1000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
  }
}

beforeEach(async () => {
  permission = 'granted'
  tray = []
  shown = []
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('Notification', AndroidNotification)
  vi.stubGlobal('fetch', async () => {
    throw new Error('offline')
  })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play)
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate })
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration } })
  await i18n.changeLanguage('en')
  transport = createMockLcuTransport()
  transport.mockGameflowPhase('Lobby')

  const container = document.createElement('div')

  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RelayClientContext value={{ client: null, state: RelayClientState.CONNECTED, transport: null }}>
          <Screens />
        </RelayClientContext>
      </QueryClientProvider>,
    )
  })
  await settle()
})

afterEach(async () => {
  act(() => {
    root?.unmount()
  })
  await settle()
  document.body.replaceChildren()
  Reflect.deleteProperty(navigator, 'vibrate')
  Reflect.deleteProperty(navigator, 'serviceWorker')
  vi.restoreAllMocks()
  vi.clearAllMocks()
  getRegistration.mockImplementation(async () => {
    return registration
  })
  vi.unstubAllGlobals()
})

async function findMatch(): Promise<void> {
  await emit(LcuPaths.matchmaking.search, { isCurrentlyInQueue: true, searchState: 'Searching', timeInQueue: 0 })
  await emit(LcuPaths.gameflow.phase, 'Matchmaking')
  await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
}

describe('system notifications on Chrome for Android', () => {
  test('starting the search only vibrates', async () => {
    await emit(LcuPaths.matchmaking.search, { isCurrentlyInQueue: true, searchState: 'Searching', timeInQueue: 0 })

    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(shown).toEqual([])
    expect(document.querySelector('button')).not.toBeNull()
  })

  test('a match found is told once, and leaves the tray with the ready check', async () => {
    await findMatch()

    expect(shown).toEqual(['match-found'])
    expect(play).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledTimes(2)

    await emit(LcuPaths.gameflow.phase, 'Matchmaking')
    expect(readTray()).toEqual([])

    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    expect(shown).toEqual(['match-found', 'match-found'])
  })

  test('the turn and its last seconds, only while they last', async () => {
    await emit(LcuPaths.champSelect.session, createSession('ban'))
    expect(readTray()).toEqual(['your-turn-ban'])

    await emit(LcuPaths.champSelect.session, createSession('ban', 9))
    expect(readTray()).toEqual(['your-turn-ban', 'low-timer'])

    await emit(LcuPaths.champSelect.session, createSession('pick'))
    expect(readTray()).toEqual(['your-turn-pick'])

    await emit(LcuPaths.champSelect.session, createSession(null))
    expect(readTray()).toEqual([])
    expect(shown).toEqual(['your-turn-ban', 'low-timer', 'your-turn-pick'])
  })

  test.each([
    ['no service worker yet', async () => {}],
    [
      'the lookup fails',
      async () => {
        throw new Error('insecure')
      },
    ],
    [
      'the worker is not active',
      async () => {
        return {
          getNotifications: async () => {
            return []
          },
          showNotification: async () => {
            throw new TypeError('No active registration')
          },
        }
      },
    ],
    [
      'the lookup never answers',
      () => {
        return new Promise(() => {})
      },
    ],
  ])('%s: the screens, the sound and the vibration stay', async (_case, lookup) => {
    const unhandled = vi.fn()

    process.on('unhandledRejection', unhandled)
    getRegistration.mockImplementation(lookup)
    await findMatch()
    process.off('unhandledRejection', unhandled)

    expect(document.querySelector('button')).not.toBeNull()
    expect(play).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledTimes(2)
    expect(unhandled).not.toHaveBeenCalled()
  })

  test('without permission nothing is shown, and the rest stays', async () => {
    permission = 'denied'
    await findMatch()

    expect(shown).toEqual([])
    expect(pageNotification).not.toHaveBeenCalled()
    expect(play).toHaveBeenCalledTimes(1)
  })

  test('a permission request that fails counts as denied', async () => {
    permission = 'default'
    await expect(requestNotificationPermission()).resolves.toBe('denied')
  })
})

describe('tapping a notification', () => {
  const focus = vi.fn(async () => {})
  const openWindow = vi.fn(async () => {})

  async function tap(windows: { focus: () => Promise<void>; url: string }[]): Promise<void> {
    const listeners = new Map<string, (event: Event) => void>()

    vi.resetModules()
    vi.doMock('workbox-core', () => {
      return { clientsClaim() {} }
    })
    vi.doMock('workbox-precaching', () => {
      return { cleanupOutdatedCaches() {}, precacheAndRoute() {} }
    })
    vi.doMock('workbox-routing', () => {
      return { registerRoute() {} }
    })
    vi.stubGlobal('self', {
      addEventListener: (type: string, listener: (event: Event) => void) => {
        listeners.set(type, listener)
      },
      clients: {
        matchAll: async () => {
          return windows
        },
        openWindow,
      },
      skipWaiting() {},
    })
    await import('@/pwa-sw')

    let work: Promise<unknown> = Promise.resolve()
    const event = Object.assign(new Event('notificationclick'), {
      notification: { close: vi.fn() },
      waitUntil: (promise: Promise<unknown>) => {
        work = promise
      },
    })

    listeners.get('notificationclick')?.(event)
    await work
    expect(event.notification.close).toHaveBeenCalledTimes(1)
  }

  test('goes to the open window instead of starting another session', async () => {
    await tap([{ focus, url: 'https://app.shoma.lol/' }])

    expect(focus).toHaveBeenCalledTimes(1)
    expect(openWindow).not.toHaveBeenCalled()
  })

  test('prefers the connected window, and opens one when the browser refuses to focus it', async () => {
    const other = vi.fn(async () => {})
    const refuse = vi.fn(async () => {
      throw new Error('InvalidAccessError')
    })

    await tap([
      { focus: other, url: 'https://app.shoma.lol/' },
      { focus: refuse, url: 'https://app.shoma.lol/connected/lobby' },
    ])

    expect(other).not.toHaveBeenCalled()
    expect(refuse).toHaveBeenCalledTimes(1)
    expect(openWindow).toHaveBeenCalledWith('/')
  })

  test('opens one when there is none', async () => {
    await tap([])

    expect(openWindow).toHaveBeenCalledWith('/')
  })
})

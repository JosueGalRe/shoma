import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

interface Shown {
  close: () => void
  data: unknown
  tag: string | undefined
}

let tray: Shown[] = []
let pageTray: Shown[] = []

function put(list: () => Shown[], replace: (next: Shown[]) => void, options: NotificationOptions = {}): Shown {
  const shown = {
    close: () => {
      replace(
        list().filter((other) => {
          return other !== shown
        }),
      )
    },
    data: options.data,
    tag: options.tag,
  }

  // The browser replaces the one with the same tag
  replace([
    ...list().filter((other) => {
      return other.tag !== options.tag
    }),
    shown,
  ])

  return shown
}

function putInTray(options?: NotificationOptions): Shown {
  return put(
    () => {
      return tray
    },
    (next) => {
      tray = next
    },
    options,
  )
}

const registration = {
  getNotifications: async ({ tag }: { tag?: string } = {}) => {
    return tray.filter((shown) => {
      return tag === undefined || shown.tag === tag
    })
  },
  showNotification: async (_title: string, options?: NotificationOptions) => {
    putInTray(options)
  },
}
const getRegistration = vi.fn(async (): Promise<unknown> => {
  return registration
})

class PageNotification {
  static permission = 'granted'
  readonly close: () => void

  constructor(_title: string, options?: NotificationOptions) {
    this.close = put(
      () => {
        return pageTray
      },
      (next) => {
        pageTray = next
      },
      options,
    ).close
  }
}

function tags(list: Shown[]) {
  return list.map(({ tag }) => {
    return tag?.split(':')[0]
  })
}

async function load() {
  vi.resetModules()

  return import('@/features/notifications/notification-manager')
}

beforeEach(() => {
  vi.useFakeTimers()
  tray = []
  pageTray = []
  getRegistration.mockReset().mockImplementation(async () => {
    return registration
  })
  vi.stubGlobal('Notification', PageNotification)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration } })
})

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('notification recovery', () => {
  test("a lookup that answers late doesn't show what already ended", async () => {
    const { closeNotification, notify } = await load()

    await vi.advanceTimersByTimeAsync(0)

    let answer: (value: unknown) => void = () => {}

    getRegistration.mockImplementationOnce(() => {
      return new Promise((resolve) => {
        answer = resolve
      })
    })
    const show = vi.spyOn(registration, 'showNotification')

    notify('match-found')
    await vi.advanceTimersByTimeAsync(100)
    closeNotification('match-found')
    answer(registration)
    await vi.advanceTimersByTimeAsync(5000)

    expect(show).not.toHaveBeenCalled()
    show.mockRestore()
  })

  test('a lookup that never answers holds neither the next ones nor their closing', async () => {
    const { closeNotification, notify } = await load()

    await vi.advanceTimersByTimeAsync(0)
    getRegistration.mockImplementationOnce(() => {
      return new Promise(() => {})
    })
    notify('match-found')
    notify('your-turn-ban')
    await vi.advanceTimersByTimeAsync(5000)
    expect(tags(tray)).toEqual(['your-turn-ban'])

    closeNotification('your-turn-ban')
    await vi.advanceTimersByTimeAsync(5000)
    expect(tray).toEqual([])
  })

  test('one the browser shows late, after its phase, comes down', async () => {
    const { closeNotification, notify } = await load()
    let finish: () => void = () => {}

    await vi.advanceTimersByTimeAsync(0)
    const show = vi.spyOn(registration, 'showNotification').mockImplementationOnce(async (_title, options) => {
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      putInTray(options)
    })

    notify('match-found')
    await vi.advanceTimersByTimeAsync(100)
    closeNotification('match-found')
    await vi.advanceTimersByTimeAsync(5000)
    finish()
    await vi.advanceTimersByTimeAsync(5000)

    expect(tray).toEqual([])
    show.mockRestore()
  })

  test("one whose time ran out while the lookup answered doesn't show", async () => {
    const { notify } = await load()
    let answer: (value: unknown) => void = () => {}

    await vi.advanceTimersByTimeAsync(0)
    getRegistration.mockImplementationOnce(() => {
      return new Promise((resolve) => {
        answer = resolve
      })
    })
    notify('low-timer', { seconds: '9' }, 9)
    await vi.advanceTimersByTimeAsync(9000)
    answer(registration)
    await vi.advanceTimersByTimeAsync(100)

    expect(tray).toEqual([])
  })

  test('one still showing late takes neither the place nor the tray of the next', async () => {
    const { notify } = await load()
    let finish: () => void = () => {}

    await vi.advanceTimersByTimeAsync(0)
    vi.spyOn(registration, 'showNotification').mockImplementationOnce(async (_title, options) => {
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      putInTray({ ...options, body: 'late' })
    })

    notify('match-found')
    await vi.advanceTimersByTimeAsync(3000)
    notify('match-found')
    await vi.advanceTimersByTimeAsync(100)
    const [next] = tray

    expect(next).toBeDefined()
    finish()
    await vi.advanceTimersByTimeAsync(100)
    expect(tray).toEqual([next])
  })

  test('its time takes it down, without waiting for the phase to change', async () => {
    const { notify } = await load()

    notify('low-timer', { seconds: '9' }, 9)
    await vi.advanceTimersByTimeAsync(8900)
    expect(tags(tray)).toEqual(['low-timer'])
    await vi.advanceTimersByTimeAsync(200)
    expect(tray).toEqual([])
  })

  test("the page doesn't show one whose time ran out while the worker refused it", async () => {
    const { notify } = await load()

    await vi.advanceTimersByTimeAsync(0)
    vi.spyOn(registration, 'showNotification').mockImplementationOnce(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 9500)
      })
      throw new TypeError('No active registration')
    })
    notify('low-timer', { seconds: '9' }, 9)
    await vi.advanceTimersByTimeAsync(10_000)

    expect(pageTray).toEqual([])
  })

  test('without a worker, each one the page showed still closes', async () => {
    getRegistration.mockResolvedValue(undefined)

    const { closeNotification, notify } = await load()

    notify('your-turn-pick')
    notify('low-timer')
    await vi.advanceTimersByTimeAsync(100)
    expect(tags(pageTray)).toEqual(['your-turn-pick', 'low-timer'])

    closeNotification('your-turn-pick')
    closeNotification('low-timer')
    await vi.advanceTimersByTimeAsync(100)
    expect(pageTray).toEqual([])
  })

  test("closing takes down this page's, not another tab's with its tag", async () => {
    const { closeNotification, notify } = await load()

    notify('match-found')
    await vi.advanceTimersByTimeAsync(100)
    putInTray({ data: { expiresAt: Date.now() + 9000, id: 'other-tab' }, tag: 'match-found' })
    closeNotification('match-found')
    await vi.advanceTimersByTimeAsync(100)

    expect(tray).toHaveLength(1)
  })

  test('opening again takes down the expired ones, and the others once they expire', async () => {
    putInTray({ data: { expiresAt: Date.now() - 1, id: 'closed-page' }, tag: 'match-found' })
    putInTray({ data: { expiresAt: Date.now() + 20_000, id: 'other-tab' }, tag: 'your-turn-pick' })
    putInTray({ tag: 'push' })
    await load()
    await vi.advanceTimersByTimeAsync(100)
    expect(tags(tray)).toEqual(['your-turn-pick', 'push'])

    await vi.advanceTimersByTimeAsync(20_000)
    expect(tags(tray)).toEqual(['push'])
  })
})

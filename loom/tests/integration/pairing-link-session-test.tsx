import { act } from 'react'

import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  type RouterHistory,
  RouterProvider,
} from '@tanstack/react-router'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

const LAST_CODE = '222222'

const openSocket = vi.fn()

class SilentWebSocket extends EventTarget {
  static readonly CONNECTING = 0
  static readonly OPEN = 1

  close = vi.fn()
  readyState = 0
  send = vi.fn()

  constructor(url: string) {
    super()
    openSocket(url)
  }
}

let root: Root | null = null
let history: RouterHistory | null = null

function closeApp(): void {
  act(() => {
    root?.unmount()
  })
  history?.destroy()
  root = null
  history = null
  document.body.replaceChildren()
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 50)
    })
  })
}

// The relay's real provider, reconnection and stores, loaded anew each time, so they start from the browser's storage. The
// Routes are made here because the generated ones keep their first modules
async function loadApp(url: string): Promise<void> {
  closeApp()
  vi.resetModules()
  openSocket.mockClear()
  globalThis.history.replaceState(null, '', url)

  const { i18n } = await import('@/i18n/config')
  const { RelayClientProvider } = await import('@/core/relay/relay-client-provider')
  const { parseSearch, stringifySearch } = await import('@/lib/search-params')
  const { useGlobalSessionReconnect } = await import('@/lib/reconnect-utils')
  const { ConnectScreen } = await import('@/features/connect')
  const { connectSearchSchema } = await import('@/features/connect/connect-utils')

  await i18n.changeLanguage('en')

  const rootRoute = createRootRoute({
    component: function Root() {
      useGlobalSessionReconnect()

      return <Outlet />
    },
  })
  const indexRoute = createRoute({
    component: ConnectScreen,
    getParentRoute: () => {
      return rootRoute
    },
    path: '/',
    validateSearch: connectSearchSchema,
  })

  history = createBrowserHistory()

  const router = createRouter({ history, parseSearch, routeTree: rootRoute.addChildren([indexRoute]), stringifySearch })
  const container = document.createElement('div')

  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <RelayClientProvider>
        <RouterProvider router={router} />
      </RelayClientProvider>,
    )
  })
  await vi.waitFor(
    async () => {
      await settle()
      expect(document.querySelector('main')).not.toBeNull()
    },
    { timeout: 5000 },
  )
}

async function tap(name: string): Promise<void> {
  const button = [...document.querySelectorAll('button')].find((item) => {
    return (item.getAttribute('aria-label') ?? item.textContent) === name
  })

  if (!button) {
    throw new Error(`No button "${name}" in: ${document.body.textContent}`)
  }

  act(() => {
    button.click()
  })
  await settle()
}

function readForm(): string {
  return [...document.querySelectorAll<HTMLInputElement>('input[placeholder]')]
    .map((input) => {
      return input.value
    })
    .join('')
}

function readSavedRecentCodes(): unknown {
  return JSON.parse(localStorage.getItem('shoma:recent-sessions') ?? '{}').state.recentSessions.map(
    ({ code }: { code: string }) => {
      return code
    },
  )
}

function readSavedCode(): unknown {
  return JSON.parse(localStorage.getItem('shoma:connection') ?? '{}').state.connectionCode
}

function save(name: string, state: unknown, version: number): void {
  localStorage.setItem(name, JSON.stringify({ state, version }))
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('scrollTo', vi.fn())
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.stubGlobal('WebSocket', SilentWebSocket)
  localStorage.clear()
  sessionStorage.clear()
  save('shoma:connection', { connectionCode: LAST_CODE, deviceId: 'phone' }, 1)
  save(
    'shoma:recent-sessions',
    {
      recentSessions: [
        { code: LAST_CODE, deviceName: 'Desk' },
        { code: '333333', deviceName: 'Laptop' },
      ],
    },
    2,
  )
})

afterEach(() => {
  closeApp()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the last session, when a pairing link opens the app', () => {
  it.each([
    ['123456', '123456'],
    ['abc', ''],
  ])('?code=%s keeps it saved, for the next start to resume it', async (code, form) => {
    await loadApp(`/?code=${code}`)

    expect(readForm()).toBe(form)
    expect(openSocket).not.toHaveBeenCalled()
    expect(readSavedCode()).toBe(LAST_CODE)

    await loadApp('/')

    expect(openSocket).toHaveBeenCalled()
    expect(readSavedCode()).toBe(LAST_CODE)
  })

  it("doesn't come back once removed from the recent sessions", async () => {
    await loadApp('/?code=123456')
    await tap('Recent sessions')
    await tap('Remove Laptop')
    expect(readSavedCode()).toBe(LAST_CODE)

    await tap('Remove Desk')
    expect(readSavedCode()).toBe('')

    await loadApp('/')
    expect(readForm()).toBe('')
    expect(openSocket).not.toHaveBeenCalled()
  })

  it("removing it leaves the session that another tab connected after this one opened", async () => {
    await loadApp('/?code=123456')
    await tap('Recent sessions')

    save('shoma:connection', { connectionCode: '444444', deviceId: 'phone' }, 1)
    save(
      'shoma:recent-sessions',
      {
        recentSessions: [
          { code: '444444', deviceName: 'Other tab' },
          { code: LAST_CODE, deviceName: 'Desk' },
          { code: '333333', deviceName: 'Laptop' },
        ],
      },
      2,
    )

    await tap('Remove Desk')

    expect(readSavedCode()).toBe('444444')
    expect(readSavedRecentCodes()).toEqual(['444444', '333333'])
  })

  it('removing the one that another tab connected forgets it too', async () => {
    await loadApp('/?code=123456')
    await tap('Recent sessions')
    save('shoma:connection', { connectionCode: '333333', deviceId: 'phone' }, 1)
    await tap('Remove Laptop')

    expect(readSavedCode()).toBe('')
    expect(readSavedRecentCodes()).toEqual([LAST_CODE])
  })

  it('closes the recent sessions when another tab had already removed the others', async () => {
    await loadApp('/?code=123456')
    await tap('Recent sessions')
    save('shoma:recent-sessions', { recentSessions: [{ code: LAST_CODE, deviceName: 'Desk' }] }, 2)
    await tap('Remove Desk')

    expect(readForm()).toBe('123456')
    expect(globalThis.location.search).toBe('?code=123456')
    expect(document.activeElement?.textContent).toBe('or scan the QR code')
  })

  it.each([
    ['the only row', [LAST_CODE]],
    ['a row whose neighbor is gone too', [LAST_CODE, '333333']],
  ])('stays on a session that another tab added after removing %s', async (_, codes) => {
    const toSessions = (list: string[]) => {
      return {
        recentSessions: list.map((code) => {
          return { code, deviceName: code === LAST_CODE ? 'Desk' : null }
        }),
      }
    }

    save('shoma:recent-sessions', toSessions(codes), 2)
    await loadApp('/?code=123456')
    await tap('Recent sessions')
    save('shoma:recent-sessions', toSessions(['444444', LAST_CODE]), 2)
    await tap('Remove Desk')

    expect(new URLSearchParams(globalThis.location.search).get('view')).toBe('sessions')
    expect(document.querySelector('ul')?.textContent).toBe('444444')
    expect(document.activeElement?.textContent).toBe('444444')
  })

  it.each([
    [
      'blocks its storage',
      () => {
        const { localStorage: storage } = globalThis

        Object.defineProperty(globalThis, 'localStorage', {
          configurable: true,
          get: () => {
            throw new DOMException('', 'SecurityError')
          },
        })

        return () => {
          Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage, writable: true })
        }
      },
    ],
    [
      'can only write to it',
      () => {
        const spy = vi.spyOn(Storage.prototype, 'getItem').mockReturnValue(null)

        return () => {
          spy.mockRestore()
        }
      },
    ],
  ])('removes from memory when the browser %s', async (_, breakStorage) => {
    onTestFinished(breakStorage())
    vi.resetModules()

    const { addRecentSession, getRecentSessions, removeRecentSession } = await import(
      '@/features/connect/recent-sessions-store'
    )
    const { forgetConnectionCode, useSessionStore } = await import('@/core/state/session-store')
    const { deviceId } = useSessionStore.getState()

    addRecentSession('111111')
    addRecentSession(LAST_CODE)
    useSessionStore.getState().setConnectionCode(LAST_CODE)
    removeRecentSession('111111')
    forgetConnectionCode('111111')

    expect(getRecentSessions()).toEqual([{ code: LAST_CODE, deviceName: null }])
    expect(useSessionStore.getState().connectionCode).toBe(LAST_CODE)

    forgetConnectionCode(LAST_CODE)

    expect(useSessionStore.getState()).toMatchObject({ connectionCode: '', deviceId })
  })

  it('gives way to the code of the link with CONNECT', async () => {
    await loadApp('/?code=123456')
    await tap('Connect')

    expect(openSocket).toHaveBeenCalled()
    expect(readSavedCode()).toBe('123456')
  })
})

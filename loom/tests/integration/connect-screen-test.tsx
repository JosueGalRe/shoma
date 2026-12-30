import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  type AppScreen,
  initNavigationHistory,
  type NavigationHistoryState,
  resetNavigationForTest,
  useNavigationStore,
} from '@/core/navigation'
import { RelayClientState } from '@/core/relay/relay-client'
import { useRelayStore } from '@/core/state/relay-store'
import { useRecentSessionsStore } from '@/features/connect/recent-sessions-store'
import { i18n } from '@/i18n'
import { ConnectScreen, type ConnectScreenProps } from '@/screens/connect/connect-screen'

const frame = vi.hoisted((): { text: string | null } => {
  return { text: null }
})

vi.mock('@/features/connect/scan/read-qr-frame', () => {
  return {
    readQrFrame: () => {
      return frame.text
    },
  }
})

vi.mock('@/core/relay/use-relay-client', () => {
  return {
    useSharedRelayClient: () => {
      return {
        client: () => {
          return null
        },
        state: () => {
          return RelayClientState.DISCONNECTED
        },
      }
    },
  }
})

const connect = vi.fn()
const realConnect = useRelayStore.getState().connect

let dispose: (() => void) | null = null
let tracks: { readyState: string; stop: ReturnType<typeof vi.fn> }[] = []

const getUserMedia = vi.fn()

function createStream() {
  const track = {
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended'
    }),
  }

  tracks.push(track)

  return {
    getTracks: () => {
      return [track]
    },
  }
}

function createHistoryState(screen: AppScreen, index = 0): NavigationHistoryState {
  return { index, screen, shomaNav: true, socialLevel: 0 }
}

function parseInitialScreen(url: string): AppScreen {
  const view = new URL(url, globalThis.location.origin).searchParams.get('view')

  if (view === 'scan' || view === 'sessions') {
    return { screen: 'connect', view }
  }

  return { screen: 'connect' }
}

async function settle(ms = 0): Promise<void> {
  flush()

  await new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

  flush()
}

async function waitFor(assertion: () => void): Promise<void> {
  await vi.waitFor(
    async () => {
      await settle(20)
      assertion()
    },
    { timeout: 3000 },
  )
}

async function open(url: string, historyIndex = 0, props: ConnectScreenProps = {}): Promise<void> {
  const initialScreen = parseInitialScreen(url)

  globalThis.history.replaceState(createHistoryState(initialScreen, historyIndex), '', url)
  resetNavigationForTest({ screen: initialScreen })

  if (historyIndex > 0) {
    useNavigationStore.setState({ historyIndex })
  }

  initNavigationHistory()

  const container = document.createElement('div')

  document.body.append(container)

  dispose = render(() => {
    return <ConnectScreen {...props} />
  }, container)

  await settle()
}

function findButton(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll('button')].find((button) => {
    return (button.getAttribute('aria-label') ?? button.textContent) === name
  })
}

async function tap(name: string): Promise<void> {
  const button = findButton(name)

  if (!button) {
    throw new Error(`No button "${name}" in: ${document.body.textContent}`)
  }

  button.focus()
  button.click()
  flush()
}

function readForm(): string {
  return document.querySelector<HTMLInputElement>('input[inputmode="numeric"]')?.value ?? ''
}

const isFormOpen = () => {
  expect(findButton('or scan the QR code')).toBeDefined()
}

const isScanning = () => {
  expect(document.body.textContent).toContain('Point the camera at the QR code.')
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  frame.text = null
  tracks = []
  connect.mockReset()
  getUserMedia.mockReset()

  getUserMedia.mockImplementation(() => {
    return Promise.resolve(createStream())
  })

  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', { configurable: true, value: null, writable: true })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.stubGlobal('scrollTo', vi.fn())
  useRecentSessionsStore.setState({ recentSessions: [] })
  useRelayStore.setState({ code: '', connect, error: null, lostReason: null, status: 'idle' })
})

afterEach(() => {
  dispose?.()
  dispose = null
  document.body.replaceChildren()
  useRelayStore.setState({ connect: realConnect })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('app installation', () => {
  it('offers the browser prompt once it is available and hides it after use', async () => {
    const prompt = vi.fn()
    await open('/')
    expect(findButton('Install app')?.disabled).toBe(true)

    globalThis.dispatchEvent(
      Object.assign(new Event('beforeinstallprompt'), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) }),
    )
    flush()
    await tap('Install app')
    await settle()

    expect(prompt).toHaveBeenCalledOnce()
    expect(findButton('Install app')?.disabled).toBe(true)
  })

  it('uses the supplied label and action without a browser prompt', async () => {
    const onInstallClick = vi.fn()
    await open('/', 0, { installButtonLabel: 'Add to device', onInstallClick })

    await tap('Add to device')

    expect(onInstallClick).toHaveBeenCalledOnce()
  })
})

describe('pairing link', () => {
  it('fills the form and only connects with CONNECT, as many times as pressed', async () => {
    await open('/?code=012345')

    expect(readForm()).toBe('012345')
    expect(connect).not.toHaveBeenCalled()

    await tap('Connect')
    await tap('Connect')

    expect(connect.mock.calls).toEqual([['012345'], ['012345']])
  })

  it.each(['1e5', '12345', '1234567', '12345a', '%20123456', '%22123456%22'])('ignores ?code=%s', async (code) => {
    await open(`/?code=${code}`)

    expect(readForm()).toBe('')
    expect(findButton('Connect')?.closest('[inert]')).not.toBeNull()
  })
})

describe('recent sessions', () => {
  const sessions = [
    { code: '111111', deviceName: 'Desk' },
    { code: '222222', deviceName: null },
  ]

  it('has no way in without sessions', async () => {
    await open('/')

    expect(findButton('Recent sessions')).toBeUndefined()
  })

  it('opens apart, and the arrow goes back to the form as it was', async () => {
    useRecentSessionsStore.setState({ recentSessions: sessions })
    await open('/?code=123456')
    await tap('Recent sessions')

    await waitFor(() => {
      expect(document.querySelector('h1')?.textContent).toBe('Recent Sessions')
    })

    expect(document.querySelector('ul')?.textContent).toBe('Desk111111222222')

    await tap('Back')
    await waitFor(isFormOpen)

    expect(readForm()).toBe('123456')
    expect(document.activeElement).toBe(findButton('Recent sessions'))
    expect(connect).not.toHaveBeenCalled()
  })

  it('reconnects with the tapped one', async () => {
    useRecentSessionsStore.setState({ recentSessions: sessions })
    await open('/')
    await tap('Recent sessions')
    await tap('Desk111111')
    await waitFor(isFormOpen)

    expect(connect.mock.calls).toEqual([['111111']])
    expect(readForm()).toBe('111111')
  })

  it('removes them here, and goes back after the last one', async () => {
    useRecentSessionsStore.setState({ recentSessions: sessions })
    await open('/')
    await tap('Recent sessions')
    await tap('Remove Desk')

    expect(document.querySelectorAll('li')).toHaveLength(1)
    expect(document.activeElement?.textContent).toBe('222222')

    await tap('Remove 222222')
    await waitFor(isFormOpen)

    await waitFor(() => {
      expect(globalThis.location.search).toBe('')
    })

    expect(useRecentSessionsStore.getState().recentSessions).toEqual([])
    expect(findButton('Recent sessions')).toBeUndefined()
    expect(connect).not.toHaveBeenCalled()
  })
})

describe('scanner', () => {
  it('asks for the back camera, without sound, only after the tap', async () => {
    await open('/')
    expect(getUserMedia).not.toHaveBeenCalled()

    await tap('or scan the QR code')
    await waitFor(isScanning)

    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(getUserMedia.mock.calls[0]?.[0]).toMatchObject({ audio: false, video: { facingMode: { ideal: 'environment' } } })
  })

  it('waits for a tap when the URL opens it', async () => {
    await open('/?view=scan')
    expect(getUserMedia).not.toHaveBeenCalled()

    await tap('Turn on camera')
    await waitFor(isScanning)
  })

  it("goes on after a QR that isn't Conduit's, and connects once with the good one", async () => {
    await open('/')
    await tap('or scan the QR code')
    await waitFor(isScanning)

    frame.text = 'https://evil.example/?code=999999'

    await waitFor(() => {
      expect(document.querySelector('[role=status]')?.textContent).toContain("isn't from Conduit")
    })

    expect(tracks[0]?.stop).not.toHaveBeenCalled()
    expect(connect).not.toHaveBeenCalled()

    frame.text = `${globalThis.location.origin}/?code=012345`
    await waitFor(isFormOpen)
    await settle(300)

    expect(connect.mock.calls).toEqual([['012345']])
    expect(tracks[0]?.readyState).toBe('ended')
    expect(readForm()).toBe('012345')
  })

  it.each([
    ['NotAllowedError', 'Camera access is blocked.'],
    ['NotFoundError', "The camera couldn't start."],
  ])('says %s, tries again and leaves for the form', async (name, message) => {
    getUserMedia.mockRejectedValueOnce(new DOMException('', name))
    await open('/')
    await tap('or scan the QR code')

    await waitFor(() => {
      expect(document.body.textContent).toContain(message)
    })

    await tap('Turn on camera')
    await waitFor(isScanning)
    await tap('or enter the code')

    expect(tracks[0]?.readyState).toBe('ended')
    await waitFor(isFormOpen)
  })

  it('says so without a camera API (a page over HTTP)', async () => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined })
    await open('/')
    await tap('or scan the QR code')

    await waitFor(() => {
      expect(document.body.textContent).toContain("The camera couldn't start.")
    })
  })

  it('turns off a camera allowed after leaving, and connects to nothing', async () => {
    const permission = Promise.withResolvers<ReturnType<typeof createStream>>()

    getUserMedia.mockReturnValueOnce(permission.promise)
    frame.text = `${globalThis.location.origin}/?code=012345`
    await open('/')
    await tap('or scan the QR code')

    await waitFor(() => {
      expect(getUserMedia).toHaveBeenCalled()
    })

    await tap('Back')
    await waitFor(isFormOpen)

    permission.resolve(createStream())
    await settle(300)

    expect(tracks[0]?.readyState).toBe('ended')
    expect(connect).not.toHaveBeenCalled()
  })

  it("turns off with the browser's Back, and Forward doesn't turn it on", async () => {
    await open('/')
    await tap('or scan the QR code')
    await waitFor(isScanning)

    globalThis.history.back()
    await waitFor(isFormOpen)
    expect(tracks[0]?.readyState).toBe('ended')

    globalThis.history.forward()

    await waitFor(() => {
      expect(findButton('Turn on camera')).toBeDefined()
    })

    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it("stays off with Forward when the form was over an empty sessions' URL", async () => {
    await open('/?view=sessions')
    await tap('or scan the QR code')
    await waitFor(isScanning)

    globalThis.history.back()
    await waitFor(isFormOpen)
    expect(tracks[0]?.readyState).toBe('ended')

    globalThis.history.forward()

    await waitFor(() => {
      expect(findButton('or enter the code')).toBeDefined()
    })

    await settle(100)

    expect(findButton('Turn on camera')).toBeDefined()
    expect(getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('stays off when the history opens it after a tap on the recent sessions', async () => {
    useRecentSessionsStore.setState({ recentSessions: [{ code: '111111', deviceName: 'Desk' }] })
    globalThis.history.replaceState(createHistoryState({ screen: 'connect', view: 'scan' }, 0), '', '/')
    globalThis.history.pushState(createHistoryState({ screen: 'connect' }, 1), '', '/')
    await open('/', 1)
    await tap('Recent sessions')

    await waitFor(() => {
      expect(findButton('Remove Desk')).toBeDefined()
    })

    globalThis.history.go(-2)

    await waitFor(() => {
      expect(findButton('or enter the code')).toBeDefined()
    })

    await settle(100)

    expect(findButton('Turn on camera')).toBeDefined()
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  it('turns off in the background and stays off on return', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get')

    await open('/')
    await tap('or scan the QR code')
    await waitFor(isScanning)

    visibility.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    flush()
    expect(tracks[0]?.readyState).toBe('ended')

    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    flush()
    await settle(300)

    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(findButton('Turn on camera')).toBeDefined()
  })

  it('says so when the system takes the camera away', async () => {
    await open('/')
    await tap('or scan the QR code')
    await waitFor(isScanning)

    const [track] = tracks

    if (track) {
      track.readyState = 'ended'
    }

    await waitFor(() => {
      expect(document.body.textContent).toContain("The camera couldn't start.")
    })
  })
})

import { Match, render, Switch } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths, MobileOpcode } from '@shoma/protocol-contract'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { createLcuQueryOptions, gameflowPhaseDescriptor, lobbySessionDescriptor } from '@/core/lcu/queries'
import { useLcuCacheClear } from '@/core/lcu/use-lcu-cache-clear'
import { pathToScreen, resetNavigationForTest, screenToPath, useNavigationStore } from '@/core/navigation'
import { readQueryData } from '@/core/query-utils'
import { LcuTransport } from '@/core/relay/lcu-transport'
import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { createInitialRelayStoreState, useRelayStore } from '@/core/state/relay-store'
import { useSessionStore } from '@/core/state/session-store'
import { initialUiStoreState, useUiStore } from '@/core/state/ui-store'
import { TurnNotifications } from '@/features/champ-select/components/turn-notifications'
import { useQueuePopFeedback } from '@/features/feedback/queue-pop-feedback'
import { isGameflowPhase } from '@/features/gameflow/lib/resolve-gameflow-navigation'
import { useStickyLobbyStore } from '@/features/lobby/lobby-store'
import { requestNotificationPermission } from '@/features/notifications/notification-manager'
import { useQueue } from '@/features/queue/use-queue'
import { i18n } from '@/i18n'
import { ChampSelectScreen } from '@/screens/champ-select/champ-select-screen'
import { ConnectedShell } from '@/screens/connected/connected-shell'
import { LobbyScreen } from '@/screens/lobby/lobby-screen'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

import { MockRelayClient } from '../helpers/mock-relay-client'

const play = vi.fn(async () => {})
const vibrate = vi.fn(() => {
  return true
})
const pageNotification = vi.fn()

let permission: NotificationPermission
let tray: { close: () => void; data: unknown; tag: string | undefined }[] = []
let shown: (string | undefined)[] = []
let transport: MockLcuTransport
let realTransport: LcuTransport | undefined
let dispose: (() => void) | null = null
let container: HTMLDivElement | null = null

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
      close: () => {
        tray = tray.filter((other) => {
          return other !== notification
        })
      },
      data,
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
  const sharedTransport = useSharedLCUTransport()
  const phaseQuery = useQuery(() => {
    return createLcuQueryOptions(gameflowPhaseDescriptor, sharedTransport())
  })
  const phase = () => {
    const current = readQueryData(phaseQuery) ?? null

    return isGameflowPhase(current) ? current : null
  }

  useQueue()
  useQueuePopFeedback(phase)

  return (
    <>
      <TurnNotifications />

      <button type="button">Accept</button>
    </>
  )
}

function ConnectedApp() {
  useLcuCacheClear()

  const navigation = useNavigationStore()

  return (
    <ConnectedShell>
      <Switch fallback={<LobbyScreen />}>
        <Match when={navigation.screen.screen === 'lobby'}>
          <LobbyScreen />
        </Match>

        <Match when={navigation.screen.screen === 'champ-select'}>
          <ChampSelectScreen />
        </Match>
      </Switch>
    </ConnectedShell>
  )
}

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return () => {
        return realTransport ?? transport
      }
    },
  }
})

async function settle(ms = 20): Promise<void> {
  flush()
  await vi.advanceTimersByTimeAsync(ms)
  flush()
}

async function emit(path: string, content: unknown): Promise<void> {
  transport.emitUpdate(path, content)
  await settle()
}

function readTray() {
  return tray.map(({ tag }) => {
    return readKind(tag)
  })
}

function createSession(type: 'ban' | 'pick' | null, seconds = 30) {
  return {
    actions: type
      ? [[{ actorCellId: 0, championId: 0, completed: false, id: type === 'ban' ? 1 : 2, isInProgress: true, type }]]
      : [],
    localPlayerCellId: 0,
    myTeam: [{ cellId: 0, championId: 0 }],
    theirTeam: [],
    timer: { adjustedTimeLeftInPhase: seconds * 1000, phase: 'BAN_PICK', totalTimeInPhase: 30_000 },
  }
}

beforeEach(async () => {
  vi.useFakeTimers()
  permission = 'granted'
  tray = []
  shown = []
  vi.stubGlobal('Notification', AndroidNotification)

  vi.stubGlobal('fetch', async () => {
    throw new Error('offline')
  })

  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate })

  const serviceWorker = Object.assign(new EventTarget(), { getRegistration })

  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorker })
  await i18n.changeLanguage('en')
  transport = createMockLcuTransport()
  transport.mockGameflowPhase('Lobby')

  container = document.createElement('div')
  document.body.append(container)
})

async function renderScreen(
  screen: () => JSX.Element,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  dispose?.()

  if (!container) {
    throw new Error('Missing container')
  }

  dispose = render(() => {
    return (
      <QueryClientProvider client={client}>
        <RelayClientContext
          value={{
            client: () => {
              return null
            },
            state: () => {
              return RelayClientState.CONNECTED
            },
            transport: () => {
              return null
            },
          }}
        >
          {screen()}
        </RelayClientContext>
      </QueryClientProvider>
    )
  }, container)

  await settle()
}

afterEach(async () => {
  dispose?.()
  dispose = null
  container = null
  await settle()

  if (realTransport) {
    realTransport.close()
    realTransport = undefined
    useStickyLobbyStore.getState().clearStickyLobby()
  }

  document.body.replaceChildren()
  Reflect.deleteProperty(navigator, 'vibrate')
  Reflect.deleteProperty(navigator, 'serviceWorker')
  vi.restoreAllMocks()
  vi.clearAllMocks()

  getRegistration.mockImplementation(async () => {
    return registration
  })

  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function findMatch(): Promise<void> {
  await emit(LcuPaths.matchmaking.search, { isCurrentlyInQueue: true, searchState: 'Searching', timeInQueue: 0 })
  await emit(LcuPaths.gameflow.phase, 'Matchmaking')
  await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
}

describe('match status and notifications', () => {
  const gameData = { gameId: 10, queue: { gameMode: 'CHERRY', id: 1700 } }
  const invite = { fromSummonerName: 'Pilot', gameConfig: { gameMode: 'Arena' }, invitationId: 'first' }
  const slot = { championId: 103, perks: '', positionPreference: 'MIDDLE', skinId: 0, spell1: 4, spell2: 14 }
  const leader = {
    allowedInviteOthers: true,
    gameName: 'Me',
    isLeader: true,
    playerSlots: [slot, slot],
    puuid: 'me',
    summonerId: 9,
  }
  const friend = { gameName: 'Ahri', isLeader: false, memberData: { isPlayerReady: 'true' }, puuid: 'friend', summonerId: 1 }

  afterEach(() => {
    useSessionStore.getState().setConnectionCode('')
    useRelayStore.setState(createInitialRelayStoreState())
    useUiStore.setState(initialUiStoreState)
    resetNavigationForTest({ pairingCode: undefined, screen: { screen: 'connect' } })
    flush()
  })

  async function openPendingLobby(phase: string | null, kind: 'custom' | 'missing' | 'swift' = 'swift') {
    const client = new MockRelayClient()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const writes: string[] = []
    const gameConfig =
      kind === 'custom'
        ? {
            customLobbyName: 'My game',
            customTeam100: [leader],
            customTeam200: [friend],
            gameMode: 'CLASSIC',
            isCustom: true,
            queueId: 3100,
          }
        : { gameMode: 'SWIFTPLAY', queueId: 480, showQuickPlaySlotSelection: true }
    let pending = Promise.withResolvers<void>()
    let reads = 0

    vi.stubGlobal('scrollTo', () => {})
    useSessionStore.getState().setConnectionCode('111111')
    useRelayStore.setState({ status: 'connected' })
    resetNavigationForTest({ pairingCode: undefined, screen: { screen: 'lobby' } })
    transport.setState(LcuPaths.gameflow.phase, phase, phase === null ? 404 : 200)

    if (kind !== 'missing') {
      transport.setState(LcuPaths.lobby.lobby, {
        canStartActivity: true,
        gameConfig: { ...gameConfig, mapId: 11, maxTeamSize: 5 },
        localMember: leader,
        members: [leader, friend],
        partyId: 'A',
        partyType: 'closed',
      })
    }

    client.send = async (payload) => {
      const frame: unknown[] = JSON.parse(payload)
      const [opcode, id, path, method] = frame

      if (opcode !== MobileOpcode.REQUEST || typeof path !== 'string') {
        return
      }

      if (method !== LcuHttpMethod.GET) {
        writes.push(`${String(method)} ${path}`)
        client.emitData([MobileOpcode.RESPONSE, id, 200, null])

        return
      }

      // Hold every initial GET with its original answer. Live updates can still overtake it.
      const { content, status } = await transport.request(path)

      if (path === LcuPaths.gameflow.phase) {
        reads += 1

        await pending.promise
      }

      client.emitData([MobileOpcode.RESPONSE, id, status, content])
    }

    realTransport = new LcuTransport(client)

    await renderScreen(() => {
      return <ConnectedApp />
    }, queryClient)

    await settle(200)

    expect(reads).toBeGreaterThan(0)
    expect(queryClient.getQueryState(gameflowPhaseDescriptor.queryKey)).toMatchObject({ data: undefined, status: 'pending' })

    expect(queryClient.getQueryData(lobbySessionDescriptor.queryKey)).toMatchObject(
      kind === 'missing' ? lobbySessionDescriptor.notFoundValue : { localSummonerId: 9, partyId: 'A' },
    )

    expect(screenToPath(useNavigationStore.getState().screen)).toBe('/connected/lobby')

    return {
      readAgain: async (action: 'refetch' | 'retry') => {
        const previous = reads

        pending = Promise.withResolvers<void>()

        if (action === 'refetch') {
          void queryClient.refetchQueries({ queryKey: gameflowPhaseDescriptor.queryKey })
        } else {
          const retry = [...document.querySelectorAll('button')].find((button) => {
            return button.textContent === 'Retry'
          })

          retry?.click()
        }

        await settle()
        expect(reads).toBe(previous + 1)
      },
      release: async (error?: Error) => {
        if (error) {
          pending.reject(error)
        } else {
          pending.resolve()
        }

        await settle(60)

        if (error) {
          expect(queryClient.getQueryState(gameflowPhaseDescriptor.queryKey)?.status).toBe('error')
        }
      },
      update: async (path: string, content: unknown) => {
        transport.setState(path, content)
        client.emitData([MobileOpcode.UPDATE, path, 200, content])
        await settle(60)
      },
      writes,
    }
  }

  test.each(['GameStart', 'Reconnect'])('direct lobby keeps controls hidden until %s arrives', async (phase) => {
    const { release, writes } = await openPendingLobby(phase)
    const privacy = document.querySelector<HTMLElement>('[role="switch"]')

    expect.soft(privacy).toBeNull()

    privacy?.click()
    await settle()
    expect.soft(writes).toEqual([])

    await release()
    expect(document.body.textContent).toContain('The match is still in progress...')
    expect(document.querySelector('[role="switch"]')).toBeNull()
    expect(writes).toEqual([])
  })

  test('the leader can change privacy once Lobby arrives', async () => {
    const { release, writes } = await openPendingLobby('Lobby')

    expect.soft(document.querySelector('[role="switch"]')).toBeNull()

    await release()

    document.querySelector<HTMLElement>('[role="switch"]')?.click()
    await settle()
    expect(writes).toEqual([`PUT ${LcuPaths.lobby.partyType}`])
  })

  test('a live GameStart takes precedence over a late Lobby read', async () => {
    const { release, update, writes } = await openPendingLobby('Lobby')

    await update(LcuPaths.gameflow.phase, 'GameStart')
    expect(document.body.textContent).toContain('The match is still in progress...')

    await release()
    expect(document.body.textContent).toContain('The match is still in progress...')
    expect(document.querySelector('[role="switch"]')).toBeNull()
    expect(writes).toEqual([])
  })

  test('a failed initial GameStart read cannot expose party privacy before an update', async () => {
    const { release, update, writes } = await openPendingLobby('GameStart')

    expect.soft(document.querySelector('[role="progressbar"][aria-label="Loading..."]')).not.toBeNull()

    await release(new Error('Phase unavailable'))

    const privacy = document.querySelector<HTMLElement>('[role="switch"]')

    expect.soft(privacy).toBeNull()

    privacy?.click()
    await settle()
    expect.soft(writes).toEqual([])
    expect.soft(document.querySelector('[role="alert"]')?.textContent).toBe('Something went wrong.')
    expect.soft(document.body.textContent).toContain('Retry')

    await update(LcuPaths.gameflow.phase, 'Reconnect')
    expect(document.body.textContent).toContain('The match is still in progress...')
    expect(document.querySelector('[role="switch"]')).toBeNull()
    expect(writes).toEqual([])
  })

  test('retrying a failed read keeps the lobby closed until GameStart is known', async () => {
    const { readAgain, release, writes } = await openPendingLobby('GameStart')

    await release(new Error('Phase unavailable'))
    await readAgain('retry')
    expect(document.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(document.querySelector('[role="switch"]')).toBeNull()

    await release()
    expect(document.body.textContent).toContain('The match is still in progress...')
    expect(document.querySelector('[role="switch"]')).toBeNull()
    expect(writes).toEqual([])
  })

  test.each([
    ['GameStart', 'Lobby'],
    ['Lobby', 'GameStart'],
  ])('a live %s beats a stale %s retry after an error', async (live, stale) => {
    const { readAgain, release, update, writes } = await openPendingLobby(stale)

    await release(new Error('Phase unavailable'))
    await readAgain('retry')
    await update(LcuPaths.gameflow.phase, live)

    function expectLivePhase() {
      expect(Boolean(document.querySelector('[role="switch"]'))).toBe(live === 'Lobby')
      expect(document.body.textContent?.includes('The match is still in progress...')).toBe(live === 'GameStart')
      expect(document.querySelector('[role="alert"], [role="progressbar"]')).toBeNull()
      expect(writes).toEqual([])
    }

    expectLivePhase()

    await release()
    expectLivePhase()
  })

  test.each(['GameStart', 'Lobby'])('a failed background read keeps the known %s screen', async (phase) => {
    const { readAgain, release, writes } = await openPendingLobby(phase)

    await release()

    const selector = phase === 'Lobby' ? '[role="switch"]' : 'h1'
    const control = document.querySelector(selector)

    expect(control).not.toBeNull()

    await readAgain('refetch')
    expect(document.querySelector(selector)).toBe(control)

    await release(new Error('Phase unavailable'))
    expect(document.querySelector(selector)).toBe(control)
    expect(document.querySelector('[role="alert"], [role="progressbar"]')).toBeNull()
    expect(writes).toEqual([])
  })

  test.each(['None', 'Lobby'])('a missing party with a valid %s phase opens the dashboard', async (phase) => {
    const { release, writes } = await openPendingLobby(phase, 'missing')

    await release()
    expect(document.body.textContent).toContain('Create new lobby')
    expect(document.querySelector('[role="switch"], [role="alert"]')).toBeNull()
    expect(writes).toEqual([])
  })

  test('a missing phase is not None and a live Lobby restores the leader controls', async () => {
    const { release, update, writes } = await openPendingLobby(null)

    await release()
    expect.soft(document.querySelector('[role="switch"]')).toBeNull()
    expect.soft(document.body.textContent).toContain('Retry')

    await update(LcuPaths.gameflow.phase, 'Lobby')
    expect(document.querySelector('[role="switch"]')).not.toBeNull()
    expect(writes).toEqual([])
  })

  test('a live Lobby opens a custom game before the old phase read returns', async () => {
    const { release, update, writes } = await openPendingLobby('GameStart', 'custom')

    expect.soft(document.body.textContent).not.toContain('Start game')

    await update(LcuPaths.gameflow.phase, 'Lobby')
    expect(document.body.textContent).toContain('Start game')

    await release()
    expect(document.body.textContent).toContain('Start game')
    expect(writes).toEqual([])
  })

  function sendMessage(data: unknown) {
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data }))
  }

  async function openReadyCheck() {
    const lobby = await openPendingLobby('Matchmaking')

    await lobby.update(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await lobby.update(LcuPaths.gameflow.phase, 'ReadyCheck')
    await lobby.release()

    return lobby
  }

  test.each([
    ['ready-check-accept', LcuPaths.matchmaking.readyCheckAccept],
    ['ready-check-decline', LcuPaths.matchmaking.readyCheckDecline],
  ])('a native %s answers the active Ready Check once', async (action, path) => {
    const { writes } = await openReadyCheck()

    sendMessage({ action, type: 'SHOMA_NOTIFICATION_ACTION' })
    await settle()

    expect(writes).toEqual([`${LcuHttpMethod.POST} ${path}`])
  })

  test('ignores malformed and unrelated messages even during a match', async () => {
    const { writes } = await openReadyCheck()

    sendMessage(null)
    sendMessage({ action: 'ready-check-accept', type: 'UPDATE' })
    sendMessage({ action: 'other', type: 'SHOMA_NOTIFICATION_ACTION' })
    await settle()

    expect(writes).toEqual([])
  })

  test('ignores a native response when the phase has moved on', async () => {
    const { update, writes } = await openReadyCheck()

    await update(LcuPaths.gameflow.phase, 'Matchmaking')
    sendMessage({ action: 'ready-check-accept', type: 'SHOMA_NOTIFICATION_ACTION' })
    await settle()

    expect(writes).toEqual([])
  })

  test('ignores a native response while disconnected', async () => {
    const { writes } = await openReadyCheck()

    useRelayStore.getState().lose('pc')
    sendMessage({ action: 'ready-check-decline', type: 'SHOMA_NOTIFICATION_ACTION' })
    await settle()

    expect(writes).toEqual([])
  })

  test('removes the worker listener on unmount', async () => {
    const remove = vi.spyOn(navigator.serviceWorker, 'removeEventListener')
    const { writes } = await openReadyCheck()

    dispose?.()
    dispose = null
    sendMessage({ action: 'ready-check-accept', type: 'SHOMA_NOTIFICATION_ACTION' })
    await settle()

    expect(remove).toHaveBeenCalledWith('message', expect.any(Function))
    expect(writes).toEqual([])
  })

  test('ReadyCheck remains actionable while the first phase read is outstanding', async () => {
    const { release, update, writes } = await openPendingLobby('Lobby')

    await update(LcuPaths.matchmaking.readyCheck, { playerResponse: 'None', state: 'InProgress', timer: 1 })
    await update(LcuPaths.gameflow.phase, 'ReadyCheck')

    const answers = [...document.querySelectorAll('[role="alertdialog"] button:enabled')].map((button) => {
      return button.textContent
    })

    expect(answers).toEqual(['Accept', 'Decline'])

    await release()
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull()
    expect(writes).toEqual([])
  })

  test.each([
    ['ChampSelect', '/connected/champ-select', false],
    ['ChampSelect', '/connected/champ-select', true],
    ['GameStart', '/connected/champ-select', false],
    ['GameStart', '/connected/lobby', false],
    ['Reconnect', '/connected/champ-select', false],
  ] as const)('%s at %s (docked: %s) keeps the match status until Lobby', async (phase, path, docked) => {
    vi.stubGlobal('scrollTo', () => {})

    vi.stubGlobal('matchMedia', (query: string) => {
      return { addEventListener() {}, matches: docked && query.includes('min-width'), media: query, removeEventListener() {} }
    })

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const writes: string[] = []
    const request = transport.request.bind(transport)
    const pending = Promise.withResolvers<void>()

    transport.request = (url, method, body) => {
      if (method && method !== LcuHttpMethod.GET) {
        writes.push(url)
      }

      // The destination must not keep an expired picker mounted while it waits for lobby data.
      if (path === '/connected/champ-select' && url === LcuPaths.lobby.lobby) {
        return pending.promise.then(() => {
          return request(url, method, body)
        })
      }

      return request(url, method, body)
    }

    useSessionStore.getState().setConnectionCode('111111')
    useRelayStore.setState({ status: 'connected' })
    resetNavigationForTest({ pairingCode: undefined, screen: pathToScreen(path) })
    transport.mockGameflowPhase(phase)
    transport.setState(LcuPaths.gameflow.session, { gameData, phase })
    transport.mockChampSelectSession(null)

    if (phase === 'ChampSelect') {
      transport.mockChampSelectSession({
        ...createSession(null),
        gameId: 10,
        queueId: 1700,
        timer: { adjustedTimeLeftInPhase: 1000, phase: 'GAME_STARTING', totalTimeInPhase: 3000 },
      })
    }

    await renderScreen(() => {
      return <ConnectedApp />
    }, queryClient)

    await settle(60)

    if (phase === 'ChampSelect') {
      expect(document.body.textContent).toContain('Prepare for battle')

      if (docked) {
        await emit(LcuPaths.gameflow.phase, 'GameStart')
      }

      transport.emitUpdate(LcuPaths.champSelect.session, null, 404)
      transport.emitUpdate(LcuPaths.gameflow.session, { gameData, phase: 'GameStart' })

      if (!docked) {
        transport.emitUpdate(LcuPaths.gameflow.phase, 'GameStart')
      }

      await settle(60)
    }

    function expectMatch() {
      const buttons = [...document.querySelectorAll('button')].map((button) => {
        const label = button.getAttribute('aria-label') ?? button.textContent

        return button.disabled ? `${label} (disabled)` : label
      })

      const screen = {
        buttons,
        champions: document.querySelector('[aria-label="Champion"]')?.childElementCount,
        path: screenToPath(useNavigationStore.getState().screen),
        time: document.querySelector('[role="timer"]')?.textContent,
        title: document.querySelector('h1')?.textContent,
      }

      expect.soft(screen).toEqual({
        buttons: docked ? ['Open settings', 'Add Folder', 'Add Friend', 'Options'] : ['Open settings', 'Open social'],
        champions: undefined,
        path: '/connected/lobby',
        time: undefined,
        title: 'The match is still in progress...',
      })

      expect.soft(document.querySelector('[role="tab"], [role="alertdialog"]')).toBeNull()
      expect(document.body.textContent).not.toContain('Pilot')
      expect(readTray()).toEqual([])
      expect(shown).toEqual([])
      expect(writes).toEqual([])
    }

    await emit(LcuPaths.lobby.receivedInvitations, [invite])
    expectMatch()

    if (phase === 'ChampSelect' && !docked) {
      await settle(3100)
      expectMatch()
    }

    pending.resolve()
    await settle()
    expectMatch()

    for (const next of ['InProgress', 'Reconnect']) {
      // eslint-disable-next-line no-await-in-loop -- Sequential phase transitions
      await emit(LcuPaths.gameflow.phase, next)
      // eslint-disable-next-line no-await-in-loop -- Sequential phase transitions
      await emit(LcuPaths.gameflow.session, { gameData, phase: next })
      expectMatch()
    }

    await emit(LcuPaths.gameflow.phase, 'Lobby')
    await emit(LcuPaths.gameflow.session, { phase: 'Lobby' })
    await settle(60)

    expect(screenToPath(useNavigationStore.getState().screen)).toBe('/connected/lobby')
    expect(document.body.textContent).toContain('Create new lobby')
    expect(document.body.textContent).toContain('Pilot invited')
    expect(writes).toEqual([])
  })
})

describe('system notifications on Chrome for Android', () => {
  beforeEach(async () => {
    await renderScreen(() => {
      return <Screens />
    })
  })

  test('starting the search only vibrates', async () => {
    await emit(LcuPaths.matchmaking.search, { isCurrentlyInQueue: true, searchState: 'Searching', timeInQueue: 0 })

    expect(vibrate).toHaveBeenCalledTimes(1)
    expect(shown).toEqual([])
    expect(document.querySelector('button')).not.toBeNull()
  })

  test('a match found is told once, and leaves the tray with the ready check', async () => {
    using warn = vi.spyOn(console, 'warn')

    await findMatch()

    expect(shown).toEqual(['match-found'])
    expect(play).toHaveBeenCalledTimes(1)
    expect(vibrate).toHaveBeenCalledTimes(2)

    await emit(LcuPaths.gameflow.phase, 'Matchmaking')
    expect(readTray()).toEqual([])

    await emit(LcuPaths.gameflow.phase, 'ReadyCheck')
    expect(shown).toEqual(['match-found', 'match-found'])
    expect(warn).not.toHaveBeenCalled()
  })

  test('the turn and its last seconds, only while they last', async () => {
    using warn = vi.spyOn(console, 'warn')

    await emit(LcuPaths.champSelect.session, createSession('ban'))
    expect(readTray()).toEqual(['your-turn-ban'])

    await emit(LcuPaths.champSelect.session, createSession('ban', 9))
    expect(readTray()).toEqual(['your-turn-ban', 'low-timer'])

    await emit(LcuPaths.champSelect.session, createSession('pick'))
    expect(readTray()).toEqual(['your-turn-pick'])

    await emit(LcuPaths.champSelect.session, createSession(null))
    expect(readTray()).toEqual([])
    expect(shown).toEqual(['your-turn-ban', 'low-timer', 'your-turn-pick'])
    expect(warn).not.toHaveBeenCalled()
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

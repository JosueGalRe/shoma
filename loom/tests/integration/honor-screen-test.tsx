import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuHttpMethod, LcuPaths } from '@shoma/protocol-contract'
import { ToastProvider } from '@shoma/ui/toast'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest'

import { RelayClientState } from '@/core/relay/relay-client'
import { RelayClientContext } from '@/core/relay/relay-client-context'
import { resolveGameflowNavigation } from '@/features/gameflow/lib/resolve-gameflow-navigation'
import { HonorNotifications } from '@/features/honor/components/honor-notifications'
import { HonorScreen } from '@/screens/lobby/components/honor-screen'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

const notifyMock = vi.fn()
const closeNotificationMock = vi.fn()

vi.mock('@/features/notifications/notification-manager', () => {
  return {
    closeNotification: (...args: unknown[]) => {
      closeNotificationMock(...args)
    },
    notify: (...args: unknown[]) => {
      notifyMock(...args)
    },
  }
})

let transport: MockLcuTransport

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      return () => {
        return transport
      }
    },
  }
})

vi.mock('@/core/http/ddragon', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/core/http/ddragon')>()

  return {
    ...actual,
    useChampions: () => {
      return {
        data: [
          { id: 78, key: 'Poppy', name: 'Poppy' },
          { id: 202, key: 'Jhin', name: 'Jhin' },
          { id: 8, key: 'Vladimir', name: 'Vladimir' },
        ],
      }
    },
  }
})

let container: HTMLDivElement | null = null
let dispose: (() => void) | null = null
let requestSpy: MockInstance<MockLcuTransport['request']>

const sampleBallot = {
  eligibleAllies: [
    {
      botPlayer: false,
      championId: 78,
      championName: 'Poppy',
      gameName: 'Tewtsmagewts',
      puuid: 'ally-1',
      role: 'TOP',
      skinSplashPath: '',
      summonerId: 101,
      summonerName: 'Tewtsmagewts',
    },
    {
      botPlayer: false,
      championId: 202,
      championName: 'Jhin',
      gameName: 'Riot Kuniso',
      puuid: 'ally-2',
      role: 'MIDDLE',
      skinSplashPath: '',
      summonerId: 102,
      summonerName: 'Riot Kuniso',
    },
  ],
  eligibleOpponents: [
    {
      botPlayer: false,
      championId: 8,
      championName: 'Vladimir',
      gameName: 'ImmaSoloBaron',
      puuid: 'enemy-1',
      role: 'TOP',
      skinSplashPath: '',
      summonerId: 201,
      summonerName: 'ImmaSoloBaron',
    },
  ],
  gameId: 55_001,
  honoredPlayers: [],
  votePool: { votes: 2 },
}

async function flushMicrotasks(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0)
  await Promise.resolve()
  await Promise.resolve()
  flush()
  await vi.advanceTimersByTimeAsync(0)
  flush()
}

function mountHonorScreen() {
  const queryClient = new QueryClient({
    defaultOptions: {
      mutations: { retry: false },
      queries: { gcTime: 0, retry: false },
    },
  })

  container = document.createElement('div')
  document.body.append(container)
  dispose = render(() => {
    return (
      <QueryClientProvider client={queryClient}>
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
          <ToastProvider closeLabel="Close">
            <HonorScreen />
          </ToastProvider>
        </RelayClientContext>
      </QueryClientProvider>
    )
  }, container)
  flush()

  return queryClient
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  notifyMock.mockReset()
  closeNotificationMock.mockReset()
  transport = createMockLcuTransport()
  transport.setState(LcuPaths.honor.config, { Enabled: true, SecondsToVote: 40 })
  transport.setState(LcuPaths.honor.ballot, sampleBallot)
  transport.setState(LcuPaths.honor.honorPlayer, null, 204)
  transport.setState(LcuPaths.honor.submitBallot, null, 204)
  transport.setState(LcuPaths.honor.ballotRefresh, null, 204)
  transport.setState(LcuPaths.preEndOfGame.skip, null, 204)
  requestSpy = vi.spyOn(transport, 'request')
})

afterEach(() => {
  dispose?.()
  dispose = null
  container?.remove()
  container = null
  expect(console.warn).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('HonorScreen', () => {
  test('renders allies and opponents, honors a player with HEART, and allows early continue', async () => {
    mountHonorScreen()
    await flushMicrotasks()

    const allyButton = container?.querySelector('button[aria-label="Honor Tewtsmagewts"]')
    const opponentButton = container?.querySelector('button[aria-label="Honor ImmaSoloBaron"]')

    expect(allyButton).not.toBeNull()
    expect(opponentButton).not.toBeNull()
    expect(container?.textContent).toContain('Skip')

    allyButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    expect(requestSpy).toHaveBeenCalledWith(LcuPaths.honor.honorPlayer, LcuHttpMethod.POST, {
      honorType: 'HEART',
      recipientPuuid: 'ally-1',
    })

    const continueButton = [...(container?.querySelectorAll('button') ?? [])].find((button) => {
      return button.textContent?.includes('Continue (1 honored)')
    })

    expect(continueButton).toBeDefined()

    continueButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    expect(requestSpy).toHaveBeenCalledWith(LcuPaths.honor.submitBallot, LcuHttpMethod.POST, undefined)
  })

  test('auto-submits the ballot once all honor votes are spent', async () => {
    mountHonorScreen()
    await flushMicrotasks()

    container
      ?.querySelector('button[aria-label="Honor Tewtsmagewts"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    container
      ?.querySelector('button[aria-label="Honor ImmaSoloBaron"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    await vi.advanceTimersByTimeAsync(1300)
    await flushMicrotasks()

    expect(requestSpy).toHaveBeenCalledWith(LcuPaths.honor.submitBallot, LcuHttpMethod.POST, undefined)
  })

  test('rolls back optimistic honor and shows an error toast if POST /lol-honor/v1/honor fails', async () => {
    transport.setState(LcuPaths.honor.honorPlayer, { message: 'failed' }, 500)
    mountHonorScreen()
    await flushMicrotasks()

    const allyButton = container?.querySelector('button[aria-label="Honor Tewtsmagewts"]')

    allyButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(0)
    await flushMicrotasks()

    expect(allyButton?.getAttribute('aria-pressed')).toBe('false')
    expect(document.body.textContent).toContain('Could not honor Tewtsmagewts')
  })

  test('requests ballot refresh and lets the user skip PreEndOfGame when no ballot is ready', async () => {
    transport.setState(LcuPaths.honor.ballot, null, 404)
    mountHonorScreen()
    await flushMicrotasks()

    expect(container?.textContent).toContain('Loading honor ballot...')

    await vi.advanceTimersByTimeAsync(1600)
    await flushMicrotasks()

    expect(requestSpy).toHaveBeenCalledWith(LcuPaths.honor.ballotRefresh, LcuHttpMethod.POST, undefined)

    const skipButton = [...(container?.querySelectorAll('button') ?? [])].find((button) => {
      return button.textContent?.includes('Skip')
    })

    skipButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    expect(requestSpy).toHaveBeenCalledWith(LcuPaths.preEndOfGame.skip, LcuHttpMethod.POST, undefined)
  })

  test('submits the ballot automatically when the ceremony countdown reaches 0', async () => {
    transport.setState(LcuPaths.honor.config, { Enabled: true, SecondsToVote: 3 })
    mountHonorScreen()
    await flushMicrotasks()

    expect(container?.textContent).toContain('3s')

    await vi.advanceTimersByTimeAsync(3000)
    await flushMicrotasks()

    expect(requestSpy).toHaveBeenCalledWith(LcuPaths.honor.submitBallot, LcuHttpMethod.POST, undefined)
  })

  test('does not loop retries when auto-submit at 0s fails and allows manual retry', async () => {
    transport.setState(LcuPaths.honor.config, { Enabled: true, SecondsToVote: 2 })
    transport.setState(LcuPaths.honor.submitBallot, { message: 'failed' }, 500)
    mountHonorScreen()
    await flushMicrotasks()

    await vi.advanceTimersByTimeAsync(2000)
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(2000)
    await flushMicrotasks()

    const submitCalls = requestSpy.mock.calls.filter(([path]) => {
      return path === LcuPaths.honor.submitBallot
    })

    expect(submitCalls).toHaveLength(1)
    expect(container?.textContent).toContain('Could not finish honoring')

    transport.setState(LcuPaths.honor.submitBallot, null, 204)

    const retryButton = [...(container?.querySelectorAll('button') ?? [])].find((button) => {
      return button.textContent?.includes('Skip')
    })

    expect(retryButton?.hasAttribute('disabled')).toBe(false)

    retryButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    expect(
      requestSpy.mock.calls.filter(([path]) => {
        return path === LcuPaths.honor.submitBallot
      }),
    ).toHaveLength(2)
  })

  test('offers skip and never calls ballot/refresh when honor is disabled by config or mode', async () => {
    transport.setState(LcuPaths.honor.config, { Enabled: false, SecondsToVote: 40 })
    transport.setState(LcuPaths.honor.ballot, null, 404)
    mountHonorScreen()
    await flushMicrotasks()

    expect(container?.textContent).toContain('Honor is not available for this mode.')

    await vi.advanceTimersByTimeAsync(3500)
    await flushMicrotasks()

    expect(requestSpy).not.toHaveBeenCalledWith(LcuPaths.honor.ballotRefresh, LcuHttpMethod.POST, undefined)

    const skipButton = [...(container?.querySelectorAll('button') ?? [])].find((button) => {
      return button.textContent?.includes('Skip')
    })

    skipButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    expect(requestSpy).toHaveBeenCalledWith(LcuPaths.preEndOfGame.skip, LcuHttpMethod.POST, undefined)
  })

  test('stays on a skippable post-submit state without refreshing if PreEndOfGame continues after submit', async () => {
    mountHonorScreen()
    await flushMicrotasks()

    const skipButton = [...(container?.querySelectorAll('button') ?? [])].find((button) => {
      return button.textContent?.includes('Skip')
    })

    skipButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    expect(container?.textContent).toContain('Honor sent · waiting for match summary...')

    transport.emitUpdate(LcuPaths.honor.ballot, null, 404)
    await vi.advanceTimersByTimeAsync(3500)
    await flushMicrotasks()

    expect(requestSpy).not.toHaveBeenCalledWith(LcuPaths.honor.ballotRefresh, LcuHttpMethod.POST, undefined)

    const postSubmitSkip = [...(container?.querySelectorAll('button') ?? [])].find((button) => {
      return button.textContent?.includes('Skip')
    })

    expect(postSubmitSkip?.hasAttribute('disabled')).toBe(false)

    postSubmitSkip?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    expect(requestSpy).toHaveBeenCalledWith(LcuPaths.preEndOfGame.skip, LcuHttpMethod.POST, undefined)
  })

  test('blocks Continue while an honor vote mutation is still in flight', async () => {
    let resolveHonor!: () => void

    requestSpy.mockImplementation((path, method, body) => {
      if (path === LcuPaths.honor.honorPlayer) {
        return new Promise((resolve) => {
          resolveHonor = () => {
            resolve({ content: null, status: 204 })
          }
        })
      }

      return createMockLcuTransport({
        [LcuPaths.honor.ballot]: sampleBallot,
        [LcuPaths.honor.config]: { Enabled: true, SecondsToVote: 40 },
        [LcuPaths.honor.submitBallot]: { content: null, status: 204 },
      }).request(path, method, body)
    })

    mountHonorScreen()
    await flushMicrotasks()

    container
      ?.querySelector('button[aria-label="Honor Tewtsmagewts"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushMicrotasks()

    const continueButton = [...(container?.querySelectorAll('button') ?? [])].find((button) => {
      return button.textContent?.includes('Continue (1 honored)')
    })

    expect(continueButton?.hasAttribute('disabled')).toBe(true)

    resolveHonor()
    await flushMicrotasks()

    expect(continueButton?.hasAttribute('disabled')).toBe(false)
  })
})

describe('post-game navigation', () => {
  test.each(['WaitingForStats', 'PreEndOfGame', 'EndOfGame'] as const)(
    'navigates from champ select and lobby pickers back to /connected/lobby on %s',
    (phase) => {
      expect(
        resolveGameflowNavigation({
          nextPhase: phase,
          pathname: '/connected/champ-select',
          previousPhase: 'ChampSelect',
        }),
      ).toEqual({ shouldNavigate: true, targetRoute: '/connected/lobby' })

      expect(
        resolveGameflowNavigation({
          nextPhase: phase,
          pathname: '/connected/create-lobby',
          previousPhase: 'Lobby',
        }),
      ).toEqual({ shouldNavigate: true, targetRoute: '/connected/lobby' })
    },
  )
})

describe('HonorNotifications', () => {
  test('notifies once when entering PreEndOfGame in the background and closes when leaving', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    transport.setState(LcuPaths.gameflow.phase, 'InProgress')

    const queryClient = new QueryClient({
      defaultOptions: { queries: { gcTime: 0, retry: false } },
    })

    container = document.createElement('div')
    document.body.append(container)
    dispose = render(() => {
      return (
        <QueryClientProvider client={queryClient}>
          <HonorNotifications />
        </QueryClientProvider>
      )
    }, container)
    flush()
    await flushMicrotasks()

    expect(notifyMock).not.toHaveBeenCalled()

    transport.emitUpdate(LcuPaths.gameflow.phase, 'PreEndOfGame')
    await flushMicrotasks()

    expect(notifyMock).toHaveBeenCalledTimes(1)
    expect(notifyMock).toHaveBeenCalledWith('honor-ready', {}, 40)

    transport.emitUpdate(LcuPaths.gameflow.phase, 'EndOfGame')
    await flushMicrotasks()

    expect(closeNotificationMock).toHaveBeenCalledWith('honor-ready')
  })

  test('does not notify when honor is disabled by config', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    transport.setState(LcuPaths.gameflow.phase, 'PreEndOfGame')
    transport.setState(LcuPaths.honor.config, { Enabled: false, SecondsToVote: 40 })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { gcTime: 0, retry: false } },
    })

    container = document.createElement('div')
    document.body.append(container)
    dispose = render(() => {
      return (
        <QueryClientProvider client={queryClient}>
          <HonorNotifications />
        </QueryClientProvider>
      )
    }, container)
    flush()
    await flushMicrotasks()

    expect(notifyMock).not.toHaveBeenCalled()
  })
})

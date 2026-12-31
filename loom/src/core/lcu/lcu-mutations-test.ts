import { createRoot } from 'solid-js'

import { afterEach, describe, expect, test, vi } from 'vitest'

let lastRequestMethod: string | undefined
let lastRequestPath: string | undefined
let dispose: (() => void) | null = null

vi.mock('@tanstack/solid-query', () => {
  return {
    hashKey: (key: readonly unknown[]) => {
      return JSON.stringify(key)
    },
    useQueryClient: () => {
      return {
        invalidateQueries: async () => {
          return undefined
        },
      }
    },
  }
})

vi.mock('@/core/query', () => {
  return {
    useMutation: (getConfig: () => { mutationFn: () => Promise<unknown> }) => {
      return {
        mutate: () => {
          return getConfig().mutationFn()
        },
      }
    },
  }
})

vi.mock('@/core/debug', () => {
  return {
    debugError: () => {
      return undefined
    },
    debugLog: () => {
      return undefined
    },
  }
})

vi.mock('@/core/relay/use-relay-state', () => {
  return {
    useSharedLCUTransport: () => {
      const transport = createTransport()

      return () => {
        return transport
      }
    },
  }
})

vi.mock('@shoma/protocol-contract', () => {
  return {
    LcuHttpMethod: { POST: 'POST' },
    LcuPaths: {
      honor: {
        ballot: '/lol-honor-v2/v1/ballot',
        ballotRefresh: '/lol-honor-v2/v1/ballot/refresh',
        config: '/lol-honor-v2/v1/config',
        honorPlayer: '/lol-honor/v1/honor',
        submitBallot: '/lol-honor/v1/ballot',
      },
      matchmaking: {
        readyCheckAccept: '/lol-matchmaking/v1/ready-check/accept',
        readyCheckDecline: '/lol-matchmaking/v1/ready-check/decline',
      },
      preEndOfGame: {
        skip: '/lol-pre-end-of-game/v1/skip-pre-end-of-game',
      },
    },
  }
})

vi.mock('./queries/honor', () => {
  return {
    honorBallotDescriptor: { queryKey: ['honor-ballot'] },
  }
})

vi.mock('./queries/lobby', () => {
  return {
    gameflowPhaseDescriptor: { queryKey: ['gameflow'] },
    invitesDescriptor: { queryKey: ['invites'] },
    lobbySessionDescriptor: { queryKey: ['lobby'] },
    queueDescriptor: { queryKey: ['queue'] },
    queueSearchDescriptor: { queryKey: ['queue-search'] },
    readyCheckDescriptor: { queryKey: ['ready-check'] },
    sentInvitesDescriptor: { queryKey: ['sent-invites'] },
  }
})

vi.mock('./queries/game-data', () => {
  return {
    champSelectSettingsDescriptor: { queryKey: ['champ-select-settings'] },
    perksCurrentPageDescriptor: { queryKey: ['perks-current-page'] },
    perksPagesDescriptor: { queryKey: ['perks-pages'] },
  }
})

vi.mock('./queries/social', () => {
  return {
    chatSettingsDescriptor: { queryKey: ['chat-settings'] },
    friendGroupsDescriptor: { queryKey: ['friend-groups'] },
    friendRequestsDescriptor: { queryKey: ['friend-requests'] },
  }
})

const { useAcceptReadyCheck, useDeclineReadyCheck } = await import('./lcu-mutations')

function runInRoot<T>(hook: () => T): T {
  return createRoot((stop) => {
    dispose = stop

    return hook()
  })
}

function createTransport() {
  return {
    request: async (path: string, method: string) => {
      lastRequestPath = path
      lastRequestMethod = method

      return { content: null, status: 204 }
    },
  }
}

describe('lcu-mutations ready check', () => {
  afterEach(() => {
    dispose?.()
    dispose = null
  })

  test('useAcceptReadyCheck sends POST', async () => {
    lastRequestMethod = undefined
    lastRequestPath = undefined

    await runInRoot(() => {
      return useAcceptReadyCheck()
    }).mutate()

    expect(lastRequestMethod).toBe('POST')
    expect(lastRequestPath).toBe('/lol-matchmaking/v1/ready-check/accept')
  })

  test('useDeclineReadyCheck sends POST', async () => {
    lastRequestMethod = undefined
    lastRequestPath = undefined

    await runInRoot(() => {
      return useDeclineReadyCheck()
    }).mutate()

    expect(lastRequestMethod).toBe('POST')
    expect(lastRequestPath).toBe('/lol-matchmaking/v1/ready-check/decline')
  })
})

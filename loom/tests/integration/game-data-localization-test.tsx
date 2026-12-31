import { render } from '@solidjs/web'
import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { QueryClient, QueryClientProvider } from '@tanstack/solid-query'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useLobbyQueueArt } from '@/features/lobby/hooks/use-lobby-queue-art'
import { i18n } from '@/i18n'
import { createMockLcuTransport, type MockLcuTransport } from '@/testing/lcu-mock'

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

async function settle(ms = 25): Promise<void> {
  flush()

  await new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
  flush()
}

describe('game-data localization independence from LCU locale', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    // Simulate a League client installed in Japanese while Loom switches between ES and EN.
    transport = createMockLcuTransport({
      [LcuPaths.gameQueues.queues]: [
        {
          category: 'PvP',
          description: 'ランク ソロ/デュオ',
          gameMode: 'CLASSIC',
          id: 420,
          isEnabled: true,
          mapId: 11,
          name: 'ランク ソロ/デュオ',
          numPlayersPerTeam: 5,
          queueAvailability: 'Available',
        },
        {
          category: 'PvP',
          description: '未知のイベントモード',
          gameMode: 'EVENT',
          id: 9999,
          isEnabled: true,
          mapId: 11,
          name: '未知のイベントモード',
          numPlayersPerTeam: 5,
          queueAvailability: 'Available',
        },
      ],
      [LcuPaths.maps.maps]: [
        {
          assets: {},
          gameMode: 'CLASSIC',
          id: 11,
          name: 'サモナーズリフト',
        },
      ],
    })
  })

  afterEach(async () => {
    await i18n.changeLanguage('en')
    vi.unstubAllGlobals()
  })

  test('overlays localized queue and map names for Loom active language and falls back to LCU for unknown IDs', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    queryClient.setQueryData(['ddragon', 'latest-version'], '16.12.1')
    queryClient.setQueryData(
      ['cdragon', 'queues', '16.12.1', 'es'],
      new Map([[420, { description: 'Clasificatoria Solo/Dúo', id: 420, name: 'Solo/Dúo', shortName: 'Solo/Dúo' }]]),
    )
    queryClient.setQueryData(
      ['cdragon', 'maps', '16.12.1', 'es'],
      new Map([[11, { description: 'SR', id: 11, name: 'Grieta del Invocador' }]]),
    )
    queryClient.setQueryData(
      ['cdragon', 'queues', '16.12.1', 'en'],
      new Map([[420, { description: 'Ranked Solo/Duo', id: 420, name: 'Ranked Solo/Duo', shortName: 'Solo/Duo' }]]),
    )
    queryClient.setQueryData(
      ['cdragon', 'maps', '16.12.1', 'en'],
      new Map([[11, { description: 'SR', id: 11, name: "Summoner's Rift" }]]),
    )

    const root = document.createElement('div')
    let rankedArt: ReturnType<typeof useLobbyQueueArt> | undefined
    let unknownArt: ReturnType<typeof useLobbyQueueArt> | undefined

    function Probe() {
      rankedArt = useLobbyQueueArt(420)
      unknownArt = useLobbyQueueArt(9999)

      return (
        <div>
          <span data-testid="ranked-desc">{rankedArt.description}</span>

          <span data-testid="ranked-map">{rankedArt.mapName}</span>

          <span data-testid="unknown-desc">{unknownArt.description}</span>
        </div>
      )
    }

    const dispose = render(() => {
      return (
        <QueryClientProvider client={queryClient}>
          <Probe />
        </QueryClientProvider>
      )
    }, root)

    try {
      await settle()
      expect(rankedArt?.description).toBe('Ranked Solo/Duo')
      expect(rankedArt?.mapName).toBe("Summoner's Rift")
      expect(unknownArt?.description).toBe('未知のイベントモード')
      expect(root.querySelector('[data-testid="ranked-desc"]')?.textContent).toBe('Ranked Solo/Duo')
      expect(root.querySelector('[data-testid="ranked-map"]')?.textContent).toBe("Summoner's Rift")
      expect(root.querySelector('[data-testid="unknown-desc"]')?.textContent).toBe('未知のイベントモード')

      await i18n.changeLanguage('es')
      await settle()
      expect(rankedArt?.description).toBe('Clasificatoria Solo/Dúo')
      expect(rankedArt?.mapName).toBe('Grieta del Invocador')
      expect(unknownArt?.description).toBe('未知のイベントモード')
      expect(root.querySelector('[data-testid="ranked-desc"]')?.textContent).toBe('Clasificatoria Solo/Dúo')
      expect(root.querySelector('[data-testid="ranked-map"]')?.textContent).toBe('Grieta del Invocador')
      expect(root.querySelector('[data-testid="unknown-desc"]')?.textContent).toBe('未知のイベントモード')
    } finally {
      dispose()
      queryClient.clear()
    }
  })
})

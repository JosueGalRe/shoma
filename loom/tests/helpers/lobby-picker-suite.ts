import { flush } from 'solid-js'

import { LcuPaths } from '@shoma/protocol-contract'
import { describe, expect, test } from 'vitest'

import { useRelayStore } from '@/core/state/relay-store'

import { click, emit, hold, lobbyHarness, readScreen, settle } from './lobby-harness'

// What the lobby's own screen asks of whoever opens a picker, asked again of the one left open
// `create` makes a lobby of a queue, which says nothing of its pickers without `flags`
export function testPicker(
  open: (lobby?: object) => Promise<void>,
  pick: () => Promise<void>,
  create: (queueId: number, flags?: object) => object,
): void {
  const SEARCHING = { isCurrentlyInQueue: true, searchState: 'Searching' }

  test.each<[string, [string, unknown, number?]]>([
    ['the search starts', [LcuPaths.matchmaking.search, SEARCHING]],
    ['the lobby is gone', [LcuPaths.lobby.lobby, null, 404]],
  ])('once %s, it goes back to the lobby and writes nothing', async (_name, event) => {
    await open()
    await pick()

    const release = hold(`GET ${LcuPaths.lobby.lobby}`)

    await click('Confirm')
    await emit(...event)
    await release()
    await settle(100)
    expect(lobbyHarness.calls).toEqual([])
    expect(readScreen()).toBe('/connected/lobby')
  })

  test('writes nothing in a search only the client knows of yet', async () => {
    await open()
    await pick()
    lobbyHarness.transport.setState(LcuPaths.matchmaking.search, SEARCHING)
    await click('Confirm')
    expect(lobbyHarness.calls).toEqual([])
  })

  test.each([
    ['has none', 900, 0],
    ['has them', 901, 1],
  ])('confirmed before the catalog came, which says the queue %s', async (_name, queueId, sent) => {
    const release = hold(`GET ${LcuPaths.gameQueues.queues}`)

    await open(create(queueId))
    await pick()
    await click('Confirm')
    expect(lobbyHarness.calls).toEqual([])
    await release()
    await settle(100)
    expect(lobbyHarness.calls).toHaveLength(sent)
    expect(readScreen()).toBe('/connected/lobby')
  })

  describe('confirmed after reconnecting, while the catalog is asked for again', () => {
    const { queues } = LcuPaths.gameQueues
    const FLAGS = { showPositionSelector: true, showQuickPlaySlotSelection: true }

    async function openWithoutCatalog(lobby: object): Promise<void> {
      lobbyHarness.replies.set(queues, 404)
      useRelayStore.setState({ status: 'connected' })
      await open(lobby)
      await pick()
      expect(lobbyHarness.reads.get(queues)).toBe(1)
      lobbyHarness.replies.delete(queues)
    }

    async function loseAndConnect(): Promise<void> {
      useRelayStore.getState().lose('pc')
      flush()
      useRelayStore.getState().setConnected()
      flush()
      await settle()
      expect(lobbyHarness.reads.get(queues)).toBe(2)
    }

    test.each<{ flags: object; name: string; queueId: number; sent: number; status?: number }>([
      { flags: {}, name: 'says the queue has none', queueId: 900, sent: 0 },
      { flags: {}, name: 'says the queue has them', queueId: 901, sent: 1 },
      { flags: {}, name: "still isn't there", queueId: 900, sent: 1, status: 404 },
      { flags: FLAGS, name: 'says less than the lobby itself', queueId: 900, sent: 1 },
    ])('and it $name', async ({ flags, queueId, sent, status }) => {
      await openWithoutCatalog(create(queueId, flags))

      if (status !== undefined) {
        lobbyHarness.replies.set(queues, status)
      }

      const release = hold(`GET ${queues}`)

      await loseAndConnect()
      await click('Confirm')
      expect(lobbyHarness.calls).toEqual([])
      await release()
      await settle(100)
      expect(lobbyHarness.calls).toHaveLength(sent)
      expect(readScreen()).toBe('/connected/lobby')
      expect(lobbyHarness.reads.get(queues)).toBe(2)
    })

    test.each<[string, object, number]>([
      ['waits for another try without it', {}, 0],
      ["goes by the lobby's own word", FLAGS, 1],
    ])('and it fails, %s', async (_name, flags, sent) => {
      await openWithoutCatalog(create(901, flags))

      const { promise, reject } = Promise.withResolvers<void>()

      lobbyHarness.holds.set(`GET ${queues}`, promise)
      await loseAndConnect()
      await click('Confirm')
      expect(lobbyHarness.calls).toEqual([])
      lobbyHarness.holds.delete(`GET ${queues}`)
      reject(new Error('timeout'))
      await settle(100)
      expect(lobbyHarness.calls).toHaveLength(sent)

      if (sent === 0) {
        await click('Confirm')
      }

      expect(lobbyHarness.calls).toHaveLength(1)
      expect(readScreen()).toBe('/connected/lobby')
    })
  })
}

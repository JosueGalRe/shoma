import { LcuHttpMethod, LcuPaths, MobileOpcode } from '@shoma/protocol-contract'
import { describe, expect, test } from 'vitest'

import { LcuTransport, LcuTransportTimeoutError, pathToObservePattern } from '../../src/core/relay/lcu-transport'
import { MockRelayClient } from '../helpers/mock-relay-client'

function createTransport(options?: { requestTimeoutMs?: number }): { client: MockRelayClient; transport: LcuTransport } {
  const client = new MockRelayClient()

  return {
    client,
    transport: new LcuTransport(client, options),
  }
}

function parsePayload(payload: string): unknown[] {
  const parsed: unknown = JSON.parse(payload)

  if (!Array.isArray(parsed)) {
    throw new Error('Expected payload to be a frame array.')
  }

  return parsed
}

const waitForMicrotasks = () => {return new Promise<void>((resolve) => { return setTimeout(resolve, 0); })}

async function expectRejectsWith(
  promise: Promise<unknown>,
  errorConstructor: new (...args: never[]) => Error,
): Promise<void> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(errorConstructor)

    return
  }

  throw new Error(`Expected rejection with ${errorConstructor.name}`)
}

async function expectRejectsWithMessage(promise: Promise<unknown>, message: string): Promise<void> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(Error)

    if (!(error instanceof Error)) {
      throw error
    }

    expect(error.message).toBe(message)

    return
  }

  throw new Error(`Expected rejection with message: ${message}`)
}

describe('LcuTransport', () => {
  test('sends request frames and resolves matching responses', async () => {
    const { client, transport } = createTransport()

    const pending = transport.request<{ displayName: string }>(LcuPaths.summoner.summoner(1), LcuHttpMethod.GET)
    const requestFrame = parsePayload(client.sentPayloads[0] ?? '')

    expect(requestFrame).toEqual([MobileOpcode.REQUEST, 0, '/lol-summoner/v1/summoners/1', 'GET'])

    client.emitData([MobileOpcode.RESPONSE, requestFrame[1], 200, { displayName: 'Mimic' }])

    expect(await pending).toEqual({ content: { displayName: 'Mimic' }, status: 200 })
    transport.close()
  })

  test('preserves object request bodies in the frame', async () => {
    const { client, transport } = createTransport()

    const pending = transport.request('/lol-lobby/v2/lobby', LcuHttpMethod.POST, { queueId: 430 })
    const requestFrame = parsePayload(client.sentPayloads[0] ?? '')

    expect(requestFrame).toEqual([MobileOpcode.REQUEST, 0, '/lol-lobby/v2/lobby', 'POST', { queueId: 430 }])

    client.emitData([MobileOpcode.RESPONSE, requestFrame[1], 200, null])
    expect(await pending).toEqual({ content: null, status: 200 })
    transport.close()
  })

  test('withdraws a pending invitation answer right before send without cancelling another request', async () => {
    const { client, transport } = createTransport()
    let wanted = true
    const send = client.send.bind(client)

    client.send = async (payload: string, isWanted?: () => boolean) => {
      await waitForMicrotasks()

      if (isWanted?.() !== false) {
        await send(payload)
      }
    }

    const other = transport.request(LcuPaths.gameflow.phase)
    const answer = transport.request(
      `${LcuPaths.lobby.receivedInvitations}/first/accept`,
      LcuHttpMethod.POST,
      undefined,
      () => {
        return wanted
      },
    )

    const rejected = expectRejectsWithMessage(answer, 'LCU request no longer wanted.')

    wanted = false
    await waitForMicrotasks()
    client.emitData([MobileOpcode.RESPONSE, 0, 200, 'ChampSelect'])
    expect(await other).toEqual({ content: 'ChampSelect', status: 200 })
    transport.close()
    await rejected
    expect(client.sentPayloads.map(parsePayload)).toEqual([[MobileOpcode.REQUEST, 0, LcuPaths.gameflow.phase, 'GET']])
  })

  test('rejects timed out requests', async () => {
    const { client, transport } = createTransport({ requestTimeoutMs: 5 })

    const pending = transport.request(LcuPaths.gameflow.session)

    expect(parsePayload(client.sentPayloads[0] ?? '')[0]).toBe(MobileOpcode.REQUEST)

    await expectRejectsWith(pending, LcuTransportTimeoutError)
    transport.close()
  })

  test('observes snapshots and live updates, then unsubscribes cleanly', async () => {
    const { client, transport } = createTransport()
    const updates: unknown[] = []

    const unsubscribe = await transport.observe('/lol-lobby/v2/lobby', (result) => {
      updates.push(result)
    })

    const subscribeFrame = parsePayload(client.sentPayloads[0] ?? '')
    const snapshotFrame = parsePayload(client.sentPayloads[1] ?? '')

    expect(subscribeFrame).toEqual([MobileOpcode.SUBSCRIBE, '^/lol-lobby/v2/lobby$'])
    expect(snapshotFrame[0]).toBe(MobileOpcode.REQUEST)

    client.emitData([MobileOpcode.RESPONSE, snapshotFrame[1], 200, { canStartActivity: false }])
    await waitForMicrotasks()

    client.emitData([MobileOpcode.UPDATE, '/lol-lobby/v2/lobby', 200, { canStartActivity: true }])
    await waitForMicrotasks()

    expect(updates).toEqual([
      { content: { canStartActivity: false }, status: 200 },
      { content: { canStartActivity: true }, status: 200 },
    ])

    unsubscribe()
    await waitForMicrotasks()

    expect(parsePayload(client.sentPayloads[2] ?? '')).toEqual([MobileOpcode.UNSUBSCRIBE, '^/lol-lobby/v2/lobby$'])
    transport.close()
  })

  describe('the first read of what it observes', () => {
    const PATH = LcuPaths.lobby.lobby

    async function observeTwice(options?: { isUpdatesOnly: boolean }) {
      const { client, transport } = createTransport()
      const first: unknown[] = []
      const second: unknown[] = []
      const push = (list: unknown[]) => {
        return ({ content }: { content: unknown }) => {
          list.push(content)
        }
      }
      const unsubscribe = await transport.observe(PATH, push(first))
      const unsubscribeSecond = await transport.observe(PATH, push(second), options)
      const readRequests = () => {
        return client.sentPayloads.map(parsePayload).filter(([opcode]) => {
          return opcode === MobileOpcode.REQUEST
        })
      }

      async function answer(content: unknown, index = 0): Promise<void> {
        client.emitData([MobileOpcode.RESPONSE, readRequests()[index]?.[1], 200, content])
        await waitForMicrotasks()
      }

      function update(content: unknown): void {
        client.emitData([MobileOpcode.UPDATE, PATH, 200, content])
      }

      return { answer, first, push, readRequests, second, transport, unsubscribe, unsubscribeSecond, update }
    }

    test('goes to everyone who wants what there is now, asked for once', async () => {
      const { answer, first, readRequests, second, update } = await observeTwice()

      await answer('snapshot')
      update('update')
      expect(first).toEqual(['snapshot', 'update'])
      expect(second).toEqual(['snapshot', 'update'])
      expect(readRequests()).toHaveLength(1)
    })

    test('is no update', async () => {
      const { answer, first, second, update } = await observeTwice({ isUpdatesOnly: true })

      await answer('snapshot')
      update('update')
      expect(first).toEqual(['snapshot', 'update'])
      expect(second).toEqual(['update'])
    })

    test("doesn't replace an update that came first", async () => {
      const { answer, first, second, update } = await observeTwice()

      update('update')
      await answer('snapshot')
      expect(first).toEqual(['update'])
      expect(second).toEqual(['update'])
    })

    test('goes to the next screen when it takes over before the answer', async () => {
      const { answer, first, second, unsubscribe } = await observeTwice()

      unsubscribe()
      await answer('snapshot')
      expect(first).toEqual([])
      expect(second).toEqual(['snapshot'])
    })

    test("of who came later isn't replaced by an older one", async () => {
      const { answer, first, push, second, transport, unsubscribe } = await observeTwice({ isUpdatesOnly: true })
      const third: unknown[] = []

      unsubscribe()
      await transport.observe(PATH, push(third))
      await answer('newer', 1)
      await answer('older')
      expect([first, second, third]).toEqual([[], [], ['newer']])
    })

    test.each([true, false])('is asked for again by who comes after everyone left (only updates still followed: %s)', async (isFollowed) => {
      const { answer, first, push, readRequests, second, transport, unsubscribe, unsubscribeSecond, update } = await observeTwice({
        isUpdatesOnly: true,
      })
      const third: unknown[] = []

      unsubscribe()

      if (!isFollowed) {
        unsubscribeSecond()
      }

      await transport.observe(PATH, push(third))
      expect(readRequests()).toHaveLength(2)
      update('update')
      await answer('old')
      await answer('older than the update', 1)
      expect(first).toEqual([])
      expect(second).toEqual(isFollowed ? ['update'] : [])
      expect(third).toEqual(['update'])
    })
  })

  test('rejects pending requests on disconnect and resubscribes on reconnect', async () => {
    const { client, transport } = createTransport()
    const events: string[] = []

    transport.onDisconnect(() => {return events.push('disconnect')})
    transport.onReconnect(() => {return events.push('reconnect')})
    await transport.observe('/lol-gameflow/v1/gameflow-phase', () => {return undefined})

    const pending = transport.request(LcuPaths.gameflow.session)

    client.emitClose()
    await expectRejectsWithMessage(pending, 'Relay client is not connected.')

    client.emitOpen()
    await waitForMicrotasks()

    expect(events).toEqual(['disconnect', 'reconnect'])
    expect(client.sentPayloads.map(parsePayload)).toContainEqual([MobileOpcode.SUBSCRIBE, '^/lol-gameflow/v1/gameflow-phase$'])
    transport.close()
  })
})

describe('pathToObservePattern', () => {
  test('escapes regex characters while preserving path wildcards', () => {
    expect(pathToObservePattern('/lol-champ-select/v1/session/*')).toBe('^/lol-champ-select/v1/session/.*$')
    expect(pathToObservePattern('/a+b/(test)')).toBe(String.raw`^/a\+b/\(test\)$`)
  })
})

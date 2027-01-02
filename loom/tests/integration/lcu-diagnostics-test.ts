import { LcuHttpMethod, LcuPaths, MobileOpcode } from '@shoma/protocol-contract'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { useDebugMode } from '@/core/debug'
import { clearLogs, formatLogs } from '@/core/logger'
import { LcuTransport, LcuTransportTimeoutError } from '@/core/relay/lcu-transport'
import { SimWorld } from '@/sim/sim-world'

import { MockRelayClient } from '../helpers/mock-relay-client'

describe('LCU diagnostics', () => {
  const [, setDebugMode] = useDebugMode()

  beforeEach(() => {
    for (const level of ['debug', 'info', 'warn', 'error', 'log'] as const) {
      vi.spyOn(console, level).mockImplementation(() => {})
    }
  })

  afterEach(() => {
    setDebugMode(false)
    clearLogs()
    localStorage.removeItem('shoma-debug')
    vi.restoreAllMocks()
  })

  test('identifies unhandled simulator requests without exposing the target account', () => {
    setDebugMode(true)
    const world = new SimWorld({ captures: {} })

    try {
      world.request('POST', LcuPaths.summoner.byPuuid('private'))

      expect(formatLogs()).toContain('method=POST path=/lol-summoner/v2/summoners/puuid/:puuid')
      expect(formatLogs()).not.toContain('private')
    } finally {
      world.dispose()
    }
  })

  test('serializes a request only for the wire with debug off', async () => {
    const client = new MockRelayClient()
    const transport = new LcuTransport(client)
    const toJSON = vi.fn(() => {
      return 'private'
    })
    const pending = transport.request(LcuPaths.lobby.lobby, LcuHttpMethod.POST, { toJSON })
    client.emitData([MobileOpcode.RESPONSE, 0, 200, null])
    await pending

    expect(toJSON).toHaveBeenCalledTimes(1)
    expect(formatLogs()).toBe('')
    transport.close()
  })

  test('records chat traffic and client closure without identifiers, query strings or bodies', async () => {
    setDebugMode(true)
    const client = new MockRelayClient()
    const transport = new LcuTransport(client)
    const path = `${LcuPaths.social.conversationMessages('private-id')}?token=private-token`
    const pending = transport.request(path, LcuHttpMethod.POST, { body: 'private-message' })
    client.emitData([MobileOpcode.RESPONSE, 0, 403, { error: 'private-error' }])
    await pending
    client.emitData([MobileOpcode.UPDATE, path, 200, [{ body: 'private-update' }]])
    client.emitData([MobileOpcode.CLIENT_CLOSED])

    const logs = formatLogs()
    expect(logs).toContain('mutation')
    expect(logs).toContain('/lol-chat/v1/conversations/:id/messages')
    expect(logs).toContain('403')
    expect(logs).toContain('update')
    expect(logs).toContain('CLIENT_CLOSED')
    expect(logs).not.toContain('private')
    transport.close()
  })

  test('records timed out reads without leaking unknown paths', async () => {
    setDebugMode(true)
    const transport = new LcuTransport(new MockRelayClient(), { requestTimeoutMs: 1 })
    await expect(transport.request('/private-path')).rejects.toBeInstanceOf(LcuTransportTimeoutError)

    expect(formatLogs()).toContain('request')
    expect(formatLogs()).toContain('timeout')
    expect(formatLogs()).not.toContain('private-path')
    transport.close()
  })
})

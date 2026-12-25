import { parse } from 'valibot'
import { describe, expect, test } from 'vitest'

import { RelayClientState } from '@/core/relay/relay-client'

import {
  CONNECT_CODE_LENGTH,
  connectSearchSchema,
  getConnectionErrorKey,
  getConnectionStatusMessage,
  isCompleteConnectCode,
  isConnectionPending,
  readPairingLink,
} from './connect-utils'

function translate(key: string): string {
  return `translated:${key}`
}

describe('connect utils', () => {
  test('treats only six-digit codes as complete', () => {
    expect(isCompleteConnectCode('12345')).toBe(false)
    expect(isCompleteConnectCode('123456')).toBe(true)
    expect(CONNECT_CODE_LENGTH).toBe(6)
  })

  test.each(['12345a', ' 12345', '123456\n', '1234567', '١٢٣٤٥٦', '-12345', '1e1000'])('refuses %j as a code', (code) => {
    expect(isCompleteConnectCode(code)).toBe(false)
    expect(parse(connectSearchSchema, { code })).toEqual({ code: undefined })
  })

  test('takes a code and a view from the URL, and ignores any other view', () => {
    expect(parse(connectSearchSchema, { code: '012345', view: 'scan' })).toEqual({ code: '012345', view: 'scan' })
    expect(parse(connectSearchSchema, { code: 123_456, view: 'admin' })).toEqual({ code: undefined, view: undefined })
  })

  test("reads the code of this app's pairing link", () => {
    expect(readPairingLink('https://app.shoma.lol/?code=012345', 'https://app.shoma.lol')).toBe('012345')
    expect(readPairingLink('http://192.168.1.20:5176/?code=123456', 'http://192.168.1.20:5176')).toBe('123456')
  })

  test.each([
    '123456',
    'https://evil.example/?code=123456',
    'https://app.shoma.lol.evil.example/?code=123456',
    'https://app.shoma.lol@evil.example/?code=123456',
    'https://user@app.shoma.lol/?code=123456',
    'http://app.shoma.lol/?code=123456',
    'https://app.shoma.lol:8443/?code=123456',
    'https://app.shoma.lol/connected/lobby?code=123456',
    'https://app.shoma.lol?code=123456',
    'https://app.shoma.lol/?code=123456&next=x',
    'https://app.shoma.lol/?next=x&code=123456',
    'https://app.shoma.lol/?code=123456#x',
    'https://app.shoma.lol/?code=1234567',
    'https://app.shoma.lol/?code=12345',
    'https://app.shoma.lol/?code=1e1000',
    'https://app.shoma.lol/?code=%31%32%33%34%35%36',
    ' https://app.shoma.lol/?code=123456',
    'data:text/html,//?code=123456',
    '',
  ])('refuses the QR %j', (link) => {
    expect(readPairingLink(link, 'https://app.shoma.lol')).toBe(null)
  })

  // Approved, but the lobby's loader is still fetching: the form would flash the code until it lands
  test('keeps the loader from the first connect until the screen leaves', () => {
    expect(isConnectionPending({ clientState: RelayClientState.DISCONNECTED, status: 'connecting' })).toBe(true)
    expect(isConnectionPending({ clientState: RelayClientState.HANDSHAKING, status: 'connecting' })).toBe(true)
    expect(isConnectionPending({ clientState: RelayClientState.CONNECTED, status: 'connected' })).toBe(true)
    expect(isConnectionPending({ clientState: RelayClientState.DISCONNECTED, status: 'disconnected' })).toBe(false)
    expect(isConnectionPending({ clientState: RelayClientState.FAILED_DESKTOP_DENIED, status: 'error' })).toBe(false)
  })

  test('derives the connection status message', () => {
    expect(
      getConnectionStatusMessage({ clientState: RelayClientState.CONNECTED, error: null, status: 'connected' }, translate),
    ).toBe('translated:connection.status.connected')

    expect(
      getConnectionStatusMessage({ clientState: RelayClientState.CONNECTING, error: null, status: 'idle' }, translate),
    ).toBe('translated:connection.connectingToRelay')

    expect(
      getConnectionStatusMessage({ clientState: RelayClientState.HANDSHAKING, error: null, status: 'idle' }, translate),
    ).toBe('translated:connection.securingConnection')

    expect(
      getConnectionStatusMessage({ clientState: RelayClientState.DISCONNECTED, error: null, status: 'idle' }, translate),
    ).toBe('translated:connection.status.ready')

    expect(
      getConnectionStatusMessage({ clientState: RelayClientState.DISCONNECTED, error: 'boom', status: 'idle' }, translate),
    ).toBe('translated:connection.status.failed')
  })

  test.each([
    [RelayClientState.FAILED_NO_DESKTOP, 'connection.errors.relayUnreachable'],
    [RelayClientState.FAILED_RELAY_UNREACHABLE, 'connection.errors.relayUnreachable'],
    [RelayClientState.FAILED_DESKTOP_DENIED, 'connection.errors.denied'],
    [RelayClientState.FAILED_INVALID_CODE, 'connection.errors.invalidCode'],
    [RelayClientState.FAILED_INVALID_TOKEN, 'connection.errors.invalidToken'],
    [RelayClientState.FAILED_MISSING_PUBKEY, 'connection.errors.missingPubkey'],
    [RelayClientState.FAILED_SESSION_EXPIRED, 'connection.errors.sessionExpired'],
    [RelayClientState.FAILED_MALFORMED_MESSAGE, 'connection.errors.malformedMessage'],
    [RelayClientState.FAILED_SERVER_ERROR, 'connection.errors.serverError'],
    [RelayClientState.FAILED_UNKNOWN, 'connection.errors.unknown'],
    [RelayClientState.CONNECTED, null],
  ])('maps %s to %s', (clientState, expected) => {
    expect(getConnectionErrorKey(clientState)).toBe(expected)
  })
})

import { MobileOpcode } from '@shoma/protocol-contract'
import { array, fallback, object, optional, picklist, pipe, regex, safeParse, string, unknown } from 'valibot'

import { RelayClientState } from '@/core/relay/relay-client'

import type { ConnectionErrorKey, ConnectionState } from './connect-types'
import type { TranslationKey } from '@/i18n'

export const CONNECT_CODE_LENGTH = 6

const CONNECT_CODE_PATTERN = /^\d{6}$/

// Anything else in the URL is ignored, so a wrong link opens the empty form
export const connectSearchSchema = object({
  code: fallback(optional(pipe(string(), regex(CONNECT_CODE_PATTERN))), undefined),
  view: fallback(optional(picklist(['scan', 'sessions'])), undefined),
})

export function isCompleteConnectCode(code: string): boolean {
  return CONNECT_CODE_PATTERN.test(code)
}

// The code of a Conduit's QR, which is exactly `<this app>/?code=<code>` (`pairing_link` in conduit's native/state.rs).
// Compared whole and never opened, so a link to anywhere else, or written any other way, is no code
export function readPairingLink(link: string, origin: string): string | null {
  const code = link.slice(-CONNECT_CODE_LENGTH)

  return isCompleteConnectCode(code) && link === `${origin}/?code=${code}` ? code : null
}

// The loader holds from the first connect until the lobby takes over.
// Once connected, this screen stays up while the lobby's loader fetches its LCU data over the relay.
// Showing the form then would flash the code
export function isConnectionPending({ clientState, status }: Pick<ConnectionState, 'clientState' | 'status'>): boolean {
  return (
    status === 'connecting' ||
    clientState === RelayClientState.CONNECTING ||
    clientState === RelayClientState.HANDSHAKING ||
    clientState === RelayClientState.CONNECTED
  )
}

export function getConnectionStatusMessage(state: ConnectionState, translate: (key: TranslationKey) => string): string {
  if (state.error) {
    return translate('connection.status.failed')
  }

  if (state.clientState === RelayClientState.CONNECTING || state.status === 'connecting') {
    return translate('connection.connectingToRelay')
  }

  if (state.clientState === RelayClientState.HANDSHAKING) {
    return translate('connection.securingConnection')
  }

  if (state.clientState === RelayClientState.CONNECTED || state.status === 'connected') {
    return translate('connection.status.connected')
  }

  return translate('connection.status.ready')
}

export function getConnectionErrorKey(clientState: RelayClientState): ConnectionErrorKey | null {
  switch (clientState) {
    case RelayClientState.FAILED_NO_DESKTOP:
    case RelayClientState.FAILED_RELAY_UNREACHABLE: {
      return 'connection.errors.relayUnreachable'
    }
    case RelayClientState.FAILED_DESKTOP_DENIED: {
      return 'connection.errors.denied'
    }
    case RelayClientState.FAILED_INVALID_CODE: {
      return 'connection.errors.invalidCode'
    }
    case RelayClientState.FAILED_INVALID_TOKEN: {
      return 'connection.errors.invalidToken'
    }
    case RelayClientState.FAILED_MISSING_PUBKEY: {
      return 'connection.errors.missingPubkey'
    }
    case RelayClientState.FAILED_SESSION_EXPIRED: {
      return 'connection.errors.sessionExpired'
    }
    case RelayClientState.FAILED_MALFORMED_MESSAGE: {
      return 'connection.errors.malformedMessage'
    }
    case RelayClientState.FAILED_SERVER_ERROR: {
      return 'connection.errors.serverError'
    }
    case RelayClientState.FAILED_UNKNOWN: {
      return 'connection.errors.unknown'
    }
    default: {
      return null
    }
  }
}

const MobileFrameSchema = array(unknown())

export function readDeviceNameFrame(payload: string): string | null {
  try {
    const parsed = safeParse(MobileFrameSchema, JSON.parse(payload))

    if (!parsed.success) {
      return null
    }

    const [opcode, , deviceName] = parsed.output

    if (opcode !== MobileOpcode.VERSION_RESPONSE || typeof deviceName !== 'string') {
      return null
    }

    const trimmedName = deviceName.trim()

    return trimmedName.length > 0 ? trimmedName : null
  } catch {
    return null
  }
}

import type { RelayClientState } from '@/core/relay/relay-client'
import type { RelayStatus } from '@/core/state/relay-store'
import type { TranslationKey } from '@/i18n'

// History state keeps the view over the code form so Back closes it.
export type ConnectView = 'scan' | 'sessions'

export const CONNECTION_ERROR_KEYS = [
  'connection.errors.denied',
  'connection.errors.invalidCode',
  'connection.errors.invalidToken',
  'connection.errors.malformedMessage',
  'connection.errors.missingPubkey',
  'connection.errors.relayUnreachable',
  'connection.errors.serverError',
  'connection.errors.sessionExpired',
  'connection.errors.unknown',
] as const satisfies readonly TranslationKey[]

export type ConnectionErrorKey = (typeof CONNECTION_ERROR_KEYS)[number]

export interface ConnectionState {
  clientState: RelayClientState
  error: string | null
  status: RelayStatus
}

export interface BlockBehindProps {
  active: boolean
}

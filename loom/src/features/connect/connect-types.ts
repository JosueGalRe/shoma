import type { RelayClientState } from '@/core/relay/relay-client'
import type { RelayStatus } from '@/core/state/relay-store'

// History state keeps the view over the code form so Back closes it.
export type ConnectView = 'scan' | 'sessions'

export type ConnectionErrorKey =
  | 'connection.errors.denied'
  | 'connection.errors.invalidCode'
  | 'connection.errors.invalidToken'
  | 'connection.errors.malformedMessage'
  | 'connection.errors.missingPubkey'
  | 'connection.errors.relayUnreachable'
  | 'connection.errors.serverError'
  | 'connection.errors.sessionExpired'
  | 'connection.errors.unknown'

export interface ConnectionState {
  clientState: RelayClientState
  error: string | null
  status: RelayStatus
}

export interface BlockBehindProps {
  active: boolean
}

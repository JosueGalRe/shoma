import type { RelayClientState } from '@/core/relay/relay-client'
import type { RelayStatus } from '@/core/state/relay-store'

// What opens over the code form; the URL keeps it, so the browser's Back closes it
export type ConnectView = 'scan' | 'sessions'

export interface ConnectSearch {
  code?: string
  view?: ConnectView
}

export interface ConnectScreenProps {
  installButtonLabel?: string
  onInstallClick?: () => void
}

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

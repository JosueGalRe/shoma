import type { ConnectView } from '../connect-types'

export interface PairingFormProps {
  closedView?: ConnectView
  code: string
  error: string | null
  hasRecentSessions: boolean
  onCodeChange: (code: string) => void
  onConnect: (code: string) => void
  onOpen: (view: ConnectView) => void
}

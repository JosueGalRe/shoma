import type { RecentSession } from '../recent-sessions-store'

export interface RecentSessionsScreenProps {
  onClose: () => void
  onReconnect: (code: string) => void
  onRemove: (code: string) => void
  sessions: RecentSession[]
}

import type { Invite } from '@/core/lcu/parsers/invites'
import type { InvitationId } from '@/core/types/branded'

export interface UseInvitesResult {
  acceptInvite: (id: InvitationId) => Promise<boolean | 'cancelled'>
  declineInvite: (id: InvitationId) => Promise<boolean | 'cancelled'>
  error: Error | null
  invites: Invite[]
  isLoading: boolean
}

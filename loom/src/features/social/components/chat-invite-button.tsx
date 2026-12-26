import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { useToast } from '@shoma/ui/use-toast'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, lobbySessionDescriptor, queueDescriptor, sentInvitesDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useInviteToLobby } from '@/features/lobby/hooks/use-invite-to-lobby'
import { canInviteOthers } from '@/features/lobby/utils/lobby-invites'

import { readGameName, readLobbyInvite } from '../lib/friend-utils'

import type { ChatInviteButtonProps } from '../social-types'

// The client's "Invite to game" for the friend in the chat, while the local player's lobby has room for them; a check
// Once the invitation is out
export function ChatInviteButton({ friend }: ChatInviteButtonProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const lobby = useQuery(createLcuQueryOptions(lobbySessionDescriptor, transport)).data
  const sentInvites = useQuery(createLcuQueryOptions(sentInvitesDescriptor, transport)).data
  const isSearching = useQuery(createLcuQueryOptions(queueDescriptor, transport)).data?.isSearching ?? false
  const invite = useInviteToLobby()
  const state = lobby && canInviteOthers(lobby, isSearching) ? readLobbyInvite(friend, lobby.members, sentInvites ?? []) : null

  useLcuObserverSync(lobbySessionDescriptor, transport)
  useLcuObserverSync(sentInvitesDescriptor, transport)
  useLcuObserverSync(queueDescriptor, transport)

  if (!lobby || state === null) {
    return null
  }

  return (
    <IconButton
      aria-label={state === 'invited' ? t('social.chat.invited') : t('social.chat.invite')}
      disabled={state === 'invited' || invite.isPending}
      onClick={() => {
        invite.mutate(
          { lobby, summonerId: friend.summonerId },
          {
            onError: () => {
              toast.add({ title: t('lobby.errors.invitePlayerFailed'), type: 'error' })
            },
            onSuccess: (isSent) => {
              if (isSent) {
                toast.add({ title: t('social.chat.inviteSent', { name: readGameName(friend.name) }), type: 'success' })
              }
            },
          },
        )
      }}
    >
      <Icon name={state === 'invited' ? 'checkmark' : 'add'} />
    </IconButton>
  )
}

import { Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { useToast } from '@shoma/ui/use-toast'
import { useQuery } from '@tanstack/solid-query'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, lobbySessionDescriptor, queueDescriptor, sentInvitesDescriptor } from '@/core/lcu/queries'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useInviteToLobby } from '@/features/lobby/hooks/use-invite-to-lobby'
import { canInviteOthers } from '@/features/lobby/utils/lobby-invites'
import { useTranslation } from '@/i18n'

import { readGameName, readLobbyInvite } from '../lib/friend-utils'

import type { ChatInviteButtonProps } from '../social-types'

// The client's "Invite to game" for the friend in the chat, while the local player's lobby has room for them; a check
// Once the invitation is out
export function ChatInviteButton(props: ChatInviteButtonProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const lobbyQuery = useQuery(() => {
    return createLcuQueryOptions(lobbySessionDescriptor, transport())
  })
  const sentInvitesQuery = useQuery(() => {
    return createLcuQueryOptions(sentInvitesDescriptor, transport())
  })
  const queueQuery = useQuery(() => {
    return createLcuQueryOptions(queueDescriptor, transport())
  })
  const invite = useInviteToLobby()

  useLcuObserverSync(lobbySessionDescriptor, transport)
  useLcuObserverSync(sentInvitesDescriptor, transport)
  useLcuObserverSync(queueDescriptor, transport)

  const inviteState = createMemo(() => {
    const lobby = readQueryData(lobbyQuery)
    const isSearching = readQueryData(queueQuery)?.isSearching ?? false

    if (!lobby || !canInviteOthers(lobby, isSearching)) {
      return null
    }

    const state = readLobbyInvite(props.friend, lobby.members, readQueryData(sentInvitesQuery) ?? [])

    return state ? { lobby, state } : null
  })

  async function sendInvite() {
    const current = inviteState()

    if (!current) {
      return
    }

    try {
      const isSent = await invite.mutate({ lobby: current.lobby, summonerId: props.friend.summonerId })

      if (isSent) {
        toast.add({ title: t('social.chat.inviteSent', { name: readGameName(props.friend.name) }), type: 'success' })
      }
    } catch {
      toast.add({ title: t('lobby.errors.invitePlayerFailed'), type: 'error' })
    }
  }

  return (
    <Show when={inviteState()}>
      {(current) => {
        return (
          <IconButton
            aria-label={current().state === 'invited' ? t('social.chat.invited') : t('social.chat.invite')}
            disabled={current().state === 'invited' || invite.isPending}
            onClick={() => {
              void sendInvite()
            }}
          >
            <Icon name={current().state === 'invited' ? 'checkmark' : 'add'} />
          </IconButton>
        )
      }}
    </Show>
  )
}

import { Avatar } from '@shoma/ui/avatar'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { useToast } from '@shoma/ui/use-toast'
import { create, props } from '@stylexjs/stylex'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { chatFoot } from '@/components/layout/toast-feet'
import { useLatestDdragonVersion } from '@/core/http/ddragon'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, currentSummonerDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useAccountStore } from '@/core/state/account-store'

import { useChatDraftsStore } from '../chat-drafts-store'
import { useActiveConversation } from '../hooks/use-active-conversation'
import { useChatLCU } from '../hooks/use-chat-lcu'
import { useChatParticipants } from '../hooks/use-chat-participants'
import { useSendChatMessage } from '../hooks/use-send-chat-message'
import { useFriendStatusLine } from '../hooks/use-social-labels'
import { mapChatMessages } from '../lib/chat-utils'
import { clashTeamTitle } from '../lib/clash-teams'
import { profileIconUrl, readCurrentUserIconId, readGameName } from '../lib/friend-utils'

import { ChatInviteButton } from './chat-invite-button'
import { ChatMessages } from './chat-messages'
import { SocialLayer } from './social-layer'

import type { ChatHeader, ChatScreenProps } from '../social-types'

// Figma "Chat" (113:4913) over Social: a friend's 1:1, with what they're doing and the invite to the lobby, or a Clash
// Team's group chat (113:5170); both draw their messages the group's way
export function ChatScreen({ onOpenChange, open, panel, target }: ChatScreenProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const ddragonVersion = useLatestDdragonVersion().data
  const currentSummoner = useQuery(createLcuQueryOptions(currentSummonerDescriptor, transport)).data
  const ownPuuid = useAccountStore((state) => {
    return state.puuid
  })
  const statusLine = useFriendStatusLine()
  const friend = target?.kind === 'friend' ? target.friend : null
  const team = target?.kind === 'clash' ? target.team : null
  const chat = useChatLCU(ownPuuid ? (friend?.id ?? null) : null, ownPuuid ? team?.conversationId : undefined)
  const participants = useChatParticipants(team?.conversationId)
  const queryClient = useQueryClient()
  const targetId = friend?.id ?? team?.conversationId
  const draftKey = ownPuuid && targetId ? `${ownPuuid}:${targetId}` : undefined
  const mutationKey = ['send-chat-message', draftKey]
  const sendMessage = useSendChatMessage(mutationKey)
  const draft = useChatDraftsStore((state) => {
    return draftKey === undefined ? undefined : state.drafts.get(draftKey)
  })
  const draftText = draft?.text ?? ''
  const setDraft = useChatDraftsStore((state) => {
    return state.setDraft
  })
  const clearSentDraft = useChatDraftsStore((state) => {
    return state.clearSentDraft
  })

  useLcuObserverSync(currentSummonerDescriptor, transport)

  const friendConversationId = friend ? chat.getConversationForFriend(friend.id)?.id : undefined
  const conversationId = team?.conversationId ?? friendConversationId
  const messages = mapChatMessages(chat.messages, {
    activeConversation: undefined,
    currentUserPuuid: ownPuuid,
    friends: friend ? [friend] : [],
    participants,
  })
  let header: ChatHeader = { iconUrl: undefined, online: false, subtitle: '', title: '' }

  if (friend) {
    header = {
      iconUrl: profileIconUrl(ddragonVersion, friend.iconId),
      online: friend.status !== 'offline',
      subtitle: statusLine(friend),
      title: readGameName(friend.name),
    }
  }

  if (team) {
    header = {
      iconUrl: team.logoUrl,
      online: false,
      subtitle: participants.length > 0 ? t('social.clash.online', { count: participants.length }) : '',
      title: clashTeamTitle(team, t('social.clash.pending')),
    }
  }

  useActiveConversation(open ? conversationId : undefined)

  async function send() {
    const body = draftText.trim()
    // A friend's 1:1 has the friend's pid for an id; without one yet, sending opens it
    const id = conversationId ?? friend?.id

    // Each chat waits only for its own message, even one sent before Social closed
    if (!id || !ownPuuid || draftKey === undefined || !draft || body === '' || queryClient.isMutating({ mutationKey }) > 0) {
      return
    }

    // Awaited, since mutate's callbacks don't run once Social closes or another chat sends
    try {
      await sendMessage.mutateAsync({ account: ownPuuid, body, conversationId: id, isNew: conversationId === undefined })
    } catch {
      toast.add({ title: t('social.chat.failed'), type: 'error' })

      return
    }

    clearSentDraft(draftKey, draft)
  }

  return (
    <SocialLayer
      actions={friend ? <ChatInviteButton friend={friend} /> : null}
      backLabel={t('common.back')}
      leading={
        target ? (
          <span aria-hidden {...props(styles.picture)}>
            <Avatar image={header.iconUrl} name={header.title} online={header.online} size="small" />
          </span>
        ) : null
      }
      open={open}
      panel={panel}
      subtitle={header.subtitle}
      title={header.title}
      titleStyle={text.heading1Bold}
      wide
      onOpenChange={onOpenChange}
    >
      <ChatMessages
        isLoading={chat.isLoading || (target !== null && !ownPuuid)}
        messages={messages}
        ownIconId={readCurrentUserIconId(currentSummoner)}
      />

      <form
        ref={chatFoot}
        {...props(styles.composer)}
        onSubmit={(event) => {
          event.preventDefault()
          void send()
        }}
      >
        {/* A field for each chat, so undo or a word still composing can't bring over the last one's text */}
        <TextField
          key={draftKey}
          aria-label={t('social.chat.message')}
          autoComplete="off"
          disabled={draftKey === undefined}
          enterKeyHint="send"
          placeholder={t('social.chat.messagePlaceholder')}
          style={styles.field}
          value={draftText}
          onValueChange={(value) => {
            if (draftKey !== undefined) {
              setDraft(draftKey, value)
            }
          }}
        />

        {/* Keeps the focus in the field, so a tap on send leaves the keyboard up for the next message */}
        <IconButton
          aria-label={t('social.chat.send')}
          disabled={draftText.trim() === ''}
          size="large"
          type="submit"
          onMouseDown={(event) => {
            event.preventDefault()
          }}
        >
          <Icon name="send" />
        </IconButton>
      </form>
    </SocialLayer>
  )
}

const styles = create({
  // Figma "Message": the field and the 48px send button, 24 from the edges
  composer: {
    alignItems: 'flex-start',
    display: 'flex',
    flexShrink: 0,
    gap: 8,
    paddingBlock: 24,
    paddingInline: 24,
  },
  field: {
    flexGrow: 1,
    minWidth: 0,
  },
  picture: {
    display: 'inline-flex',
  },
})

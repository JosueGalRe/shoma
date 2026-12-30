import { Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { Avatar } from '@shoma/ui/avatar'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/solid-query'

import { chatFoot } from '@/components/layout/toast-feet'
import { useLatestDdragonVersion } from '@/core/http/ddragon'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { createLcuQueryOptions, currentSummonerDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useAccountStore } from '@/core/state/account-store'
import { useTranslation } from '@/i18n'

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
export function ChatScreen(props: ChatScreenProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const ddragonVersionQuery = useLatestDdragonVersion()
  const currentSummonerQuery = useQuery(() => {
    return createLcuQueryOptions(currentSummonerDescriptor, transport())
  })
  const account = useAccountStore()
  const draftsStore = useChatDraftsStore()
  const statusLine = useFriendStatusLine()
  const footRef = chatFoot()
  const friend = createMemo(() => {
    return props.target?.kind === 'friend' ? props.target.friend : null
  })
  const team = createMemo(() => {
    return props.target?.kind === 'clash' ? props.target.team : null
  })
  const chat = useChatLCU(
    () => {
      return account.puuid ? (friend()?.id ?? null) : null
    },
    () => {
      return account.puuid ? team()?.conversationId : undefined
    },
  )
  const participants = useChatParticipants(() => {
    return team()?.conversationId
  })
  const queryClient = useQueryClient()
  const targetId = createMemo(() => {
    return friend()?.id ?? team()?.conversationId
  })
  const draftKey = createMemo(() => {
    const id = targetId()

    return account.puuid && id ? `${account.puuid}:${id}` : undefined
  })
  const mutationKey = createMemo(() => {
    return ['send-chat-message', draftKey()] as const
  })
  const sendMessage = useSendChatMessage(mutationKey)
  const draft = createMemo(() => {
    const key = draftKey()

    return key === undefined ? undefined : draftsStore.drafts.get(key)
  })
  const draftText = createMemo(() => {
    return draft()?.text ?? ''
  })

  useLcuObserverSync(currentSummonerDescriptor, transport)

  const friendConversationId = createMemo(() => {
    const currentFriend = friend()

    return currentFriend ? chat.getConversationForFriend(currentFriend.id)?.id : undefined
  })
  const conversationId = createMemo(() => {
    return team()?.conversationId ?? friendConversationId()
  })
  const messages = createMemo(() => {
    const currentFriend = friend()

    return mapChatMessages(chat.messages, {
      activeConversation: undefined,
      currentUserPuuid: account.puuid,
      friends: currentFriend ? [currentFriend] : [],
      participants: participants(),
    })
  })
  const header = createMemo<ChatHeader>(() => {
    const currentFriend = friend()

    if (currentFriend) {
      return {
        iconUrl: profileIconUrl(readQueryData(ddragonVersionQuery), currentFriend.iconId),
        online: currentFriend.status !== 'offline',
        subtitle: statusLine(currentFriend),
        title: readGameName(currentFriend.name),
      }
    }

    const currentTeam = team()

    if (currentTeam) {
      const count = participants().length

      return {
        iconUrl: currentTeam.logoUrl,
        online: false,
        subtitle: count > 0 ? t('social.clash.online', { count }) : '',
        title: clashTeamTitle(currentTeam, t('social.clash.pending')),
      }
    }

    return { iconUrl: undefined, online: false, subtitle: '', title: '' }
  })

  useActiveConversation(() => {
    return props.open ? conversationId() : undefined
  })

  async function send() {
    const currentFriend = friend()
    const currentConversationId = conversationId()
    const ownPuuid = account.puuid
    const currentDraftKey = draftKey()
    const currentDraft = draft()
    const body = draftText().trim()
    // A friend's 1:1 has the friend's pid for an id; without one yet, sending opens it
    const id = currentConversationId ?? currentFriend?.id

    // Each chat waits only for its own message, even one sent before Social closed
    if (
      !id ||
      !ownPuuid ||
      currentDraftKey === undefined ||
      !currentDraft ||
      body === '' ||
      queryClient.isMutating({ mutationKey: mutationKey() }) > 0
    ) {
      return
    }

    // Awaited, since mutate's callbacks don't run once Social closes or another chat sends
    try {
      await sendMessage.mutate({
        account: ownPuuid,
        body,
        conversationId: id,
        isNew: currentConversationId === undefined,
      })
    } catch {
      toast.add({ title: t('social.chat.failed'), type: 'error' })

      return
    }

    draftsStore.clearSentDraft(currentDraftKey, currentDraft)
  }

  const hasFriend = createMemo(() => {
    return friend() !== null
  })
  const hasTarget = createMemo(() => {
    return props.target !== null
  })

  return (
    <SocialLayer
      actions={
        hasFriend() ? (
          <Show when={friend()}>
            {(currentFriend) => {
              return <ChatInviteButton friend={currentFriend()} />
            }}
          </Show>
        ) : undefined
      }
      backLabel={t('common.back')}
      leading={
        hasTarget() ? (
          <span aria-hidden="true" {...attrs(styles.picture)}>
            <Avatar image={header().iconUrl} name={header().title} online={header().online} size="small" />
          </span>
        ) : undefined
      }
      open={props.open}
      panel={props.panel}
      subtitle={header().subtitle}
      title={header().title}
      titleStyle={text.heading1Bold}
      wide
      onOpenChange={props.onOpenChange}
    >
      <Show when={draftKey() ?? '__none__'} keyed>
        <ChatMessages
          isLoading={chat.isLoading || (props.target !== null && !account.puuid)}
          messages={messages()}
          ownIconId={readCurrentUserIconId(readQueryData(currentSummonerQuery))}
        />
      </Show>

      <form
        ref={footRef}
        {...attrs(styles.composer)}
        onSubmit={(event) => {
          event.preventDefault()
          void send()
        }}
      >
        {/* A field for each chat, so undo or a word still composing can't bring over the last one's text */}
        <Show when={draftKey() ?? '__none__'} keyed>
          <TextField
            aria-label={t('social.chat.message')}
            autocomplete="off"
            disabled={draftKey() === undefined}
            enterkeyhint="send"
            placeholder={t('social.chat.messagePlaceholder')}
            style={styles.field}
            value={draftText()}
            onValueChange={(value) => {
              const key = draftKey()

              if (key !== undefined) {
                draftsStore.setDraft(key, value)
              }
            }}
          />
        </Show>

        {/* Keeps the focus in the field, so a tap on send leaves the keyboard up for the next message */}
        <IconButton
          aria-label={t('social.chat.send')}
          disabled={draftText().trim() === ''}
          size="large"
          type="submit"
          onMouseDown={(event: MouseEvent) => {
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

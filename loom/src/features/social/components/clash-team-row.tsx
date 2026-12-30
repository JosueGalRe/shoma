import { useTranslation } from '@/i18n'

import { useChatParticipants } from '../hooks/use-chat-participants'
import { clashTeamTitle } from '../lib/clash-teams'

import { FriendRow } from './friend-row'

import type { ClashTeamRowProps } from '../social-types'

// The client's Clash roster entry, drawn as a friend row: the team's logo, its name and who is in its chat now
export function ClashTeamRow(props: ClashTeamRowProps) {
  const { t } = useTranslation()
  const participants = useChatParticipants(() => {
    return props.team.conversationId
  })
  const online = () => {
    return participants().length
  }

  return (
    <FriendRow
      iconUrl={props.team.logoUrl}
      name={clashTeamTitle(props.team, t('social.clash.pending'))}
      online={false}
      status={online() > 0 ? t('social.clash.online', { count: online() }) : ''}
      unread={props.unread}
      onSelect={() => {
        props.onSelect()
      }}
    />
  )
}

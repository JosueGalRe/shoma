import { useTranslation } from '@/i18n'

import { readFriendStatusDetail } from '../lib/friend-utils'

import type { Friend } from '../social-types'

export function useTranslatedStatusLabels() {
  const { t } = useTranslation()

  return {
    get away() {
      return t('social.status.away')
    },
    get busy() {
      return t('social.status.busy')
    },
    get offline() {
      return t('social.status.offline')
    },
    get online() {
      return t('social.status.online')
    },
  }
}

export function useTranslatedActivityLabels() {
  const { t } = useTranslation()

  return {
    get 'champ-select'() {
      return t('social.activity.champSelect')
    },
    get 'in-game'() {
      return t('social.activity.inGame')
    },
    get 'in-lobby'() {
      return t('social.activity.inLobby')
    },
    get 'in-queue'() {
      return t('social.activity.inQueue')
    },
  }
}

// The line under a friend's name: what they're doing, Riot Mobile, another game or their status. Without the game
// Mode: the friend list only has its raw name ("CLASSIC")
export function useFriendStatusLine() {
  const { t } = useTranslation()
  const statusLabels = useTranslatedStatusLabels()
  const activityLabels = useTranslatedActivityLabels()

  return (friend: Friend) => {
    return readFriendStatusDetail(friend.isOnMobile ? { isOnMobile: true } : { product: friend.product }, {
      activityLabel: friend.activity ? activityLabels[friend.activity] : undefined,
      riotMobileLabel: t('social.status.riotMobile'),
      statusLabel: statusLabels[friend.status],
    })
  }
}

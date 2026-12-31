import { createMemo } from 'solid-js'

import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import {
  createLcuQueryOptions,
  friendGroupsDescriptor,
  friendsDescriptor,
  type LcuFriendGroup,
  parseLcuFriends,
  useLcuFriendGroups,
} from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { RelayClientState } from '@/core/relay/relay-client'
import { useSharedRelayClient } from '@/core/relay/use-relay-client'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { t } from '@/i18n'

import type { Friend } from '../social-types'

export interface UseSocialLCUResult {
  error: string | null
  friends: Friend[]
  groups: string[]
  isLoading: boolean
}

const EMPTY_GROUPS: LcuFriendGroup[] = []

function formatSocialError(error: Error | null): string | null {
  return error ? t('social.loadFriendsFailed', { message: error.message }) : null
}

export function useSocialLCU(): UseSocialLCUResult {
  const { state: relayState } = useSharedRelayClient()
  const transport = useSharedLCUTransport()
  const friendGroupsQuery = useLcuFriendGroups(transport)
  const folders = createMemo(() => {
    return readQueryData(friendGroupsQuery) ?? EMPTY_GROUPS
  })
  const groupsKey = createMemo(() => {
    return JSON.stringify(folders())
  })
  const parsedFriendsDescriptor = createMemo(() => {
    return {
      ...friendsDescriptor,
      parse: (content: unknown) => {
        return parseLcuFriends(content, folders())
      },
      queryKey: [...friendsDescriptor.queryKey, 'groups', groupsKey()],
    }
  })
  const friendsQuery = useQuery(() => {
    return createLcuQueryOptions(parsedFriendsDescriptor(), transport())
  })

  useLcuObserverSync(parsedFriendsDescriptor, transport)
  useLcuObserverSync(friendGroupsDescriptor, transport)

  const isConnected = createMemo(() => {
    return relayState() === RelayClientState.CONNECTED
  })

  const friends = createMemo(() => {
    const data = isConnected() ? readQueryData(friendsQuery) : null

    return (data ?? []).map((friend) => {
      return friend.name ? friend : { ...friend, name: t('social.unknownFriend') }
    })
  })
  const groups = createMemo(() => {
    return isConnected()
      ? folders().map(({ name }) => {
          return name
        })
      : []
  })
  const error = createMemo(() => {
    return isConnected() ? formatSocialError(friendsQuery.error ?? friendGroupsQuery.error) : null
  })
  const isLoading = createMemo(() => {
    return (
      isConnected() &&
      (friendsQuery.isLoading || friendsQuery.isFetching || friendGroupsQuery.isLoading || friendGroupsQuery.isFetching)
    )
  })

  return {
    get error() {
      return error()
    },
    get friends() {
      return friends()
    },
    get groups() {
      return groups()
    },
    get isLoading() {
      return isLoading()
    },
  }
}

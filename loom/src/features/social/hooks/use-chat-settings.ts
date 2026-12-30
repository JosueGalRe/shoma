import { useQueryClient } from '@tanstack/solid-query'

import { useSaveChatSettings } from '@/core/lcu/lcu-mutations'
import { useLcuObserverSync } from '@/core/lcu/lcu-observer-sync'
import { chatSettingsDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { DEFAULT_FRIEND_LIST_SETTINGS } from '../lib/group-friends'

import type { FriendListSettings } from '../lib/group-friends'

// The friend list's order and grouping as the client keeps them, so loom's list and the desktop's match
export function useChatSettings() {
  const transport = useSharedLCUTransport()
  const queryClient = useQueryClient()
  const settingsQuery = useQuery(() => {
    return createLcuQueryOptions(chatSettingsDescriptor, transport())
  })
  const save = useSaveChatSettings()

  useLcuObserverSync(chatSettingsDescriptor, transport)

  return {
    // Only once read: the client writes the whole body, and a partial one would drop its other settings
    get canSave() {
      return Boolean(readQueryData(settingsQuery))
    },
    get settings() {
      return readQueryData(settingsQuery) ?? DEFAULT_FRIEND_LIST_SETTINGS
    },
    update: (patch: Partial<FriendListSettings>) => {
      const current = readQueryData(settingsQuery)

      if (!current) {
        return
      }

      const next = { ...current, ...patch }

      // Ticks at once instead of after the round trip
      queryClient.setQueryData(chatSettingsDescriptor.queryKey, next)

      save.mutate(next).catch(() => {
        void queryClient.invalidateQueries({ queryKey: chatSettingsDescriptor.queryKey })
      })
    },
  }
}

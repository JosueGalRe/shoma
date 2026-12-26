import { useEffect, useRef } from 'react'

import { hashKey, useQueryClient } from '@tanstack/react-query'

import { conversationsDescriptor, currentSummonerDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useAccountStore } from '@/core/state/account-store'
import { relayStoreSelectors, useRelayStore } from '@/core/state/relay-store'

const LCU_QUERY_KEY_PREFIX = ['lcu'] as const
const SUMMONER_QUERY_HASH = hashKey(currentSummonerDescriptor.queryKey)

/**
 * Clears all LCU query cache when the Relay connection is disconnected.
 * This prevents stale data from leaking across sessions when a user
 * reconnects with a different code. A lost session that comes back refetches what changed meanwhile.
 * The chats go with their account, which may change without losing the connection.
 */
export function useLcuCacheClear(): void {
  const queryClient = useQueryClient()
  const transport = useSharedLCUTransport()
  const status = useRelayStore(relayStoreSelectors.status)
  const previousStatus = useRef(status)
  const hadAccount = useRef(false)

  // Outside React, so no screen renders the next account over the last one's chats
  useEffect(() => {
    function setAccount(puuid: string | undefined): void {
      const last = useAccountStore.getState().puuid

      if (puuid === last) {
        return
      }

      // Neither its late answers nor the messages it hadn't sent yet
      if (last !== undefined) {
        transport?.cancelPending()
      }

      if (puuid !== undefined) {
        if (hadAccount.current) {
          void queryClient.resetQueries({ queryKey: conversationsDescriptor.queryKey })
        }

        hadAccount.current = true
      }

      useAccountStore.setState({ puuid })
    }

    const stopSummoner = queryClient.getQueryCache().subscribe((event) => {
      if (
        event.type === 'updated' &&
        event.action.type === 'success' &&
        event.query.queryHash === SUMMONER_QUERY_HASH &&
        useRelayStore.getState().status !== 'lost'
      ) {
        const summoner = queryClient.getQueryData<{ puuid?: unknown } | null>(currentSummonerDescriptor.queryKey)

        setAccount(typeof summoner?.puuid === 'string' ? summoner.puuid : undefined)
      }
    })
    const stopRelay = useRelayStore.subscribe((state) => {
      if (state.status !== 'connected') {
        setAccount(undefined)
      }
    })

    return () => {
      stopSummoner()
      stopRelay()
    }
  }, [queryClient, transport])

  useEffect(() => {
    const wasConnected =
      previousStatus.current === 'connecting' || previousStatus.current === 'connected' || previousStatus.current === 'lost'
    const isDisconnected = status === 'disconnected' || status === 'idle' || status === 'error'

    if (wasConnected && isDisconnected) {
      queryClient.removeQueries({ exact: false, queryKey: LCU_QUERY_KEY_PREFIX })
    }

    if (previousStatus.current === 'lost' && status === 'connected') {
      void queryClient.invalidateQueries({ queryKey: LCU_QUERY_KEY_PREFIX })
    }

    previousStatus.current = status
  }, [status, queryClient])
}

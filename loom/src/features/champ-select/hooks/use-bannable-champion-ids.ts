import { type Accessor, createEffect, createMemo } from 'solid-js'

import { useQueryClient } from '@tanstack/solid-query'

import { bannableChampionIdsDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'

import type { LcuTransport } from '@/core/relay/lcu-transport'

const BAN_LIST = { exact: true, queryKey: bannableChampionIdsDescriptor.queryKey }
const RETRY_DELAYS_MS = [250, 500, 1000, 2000, 4000, 4000, 4000, 4000]

export function useBannableChampionIds(transport: Accessor<LcuTransport | null>, banTurn: Accessor<string | null>) {
  const client = useQueryClient()
  const query = useQuery(() => {
    return {
      ...createLcuQueryOptions(bannableChampionIdsDescriptor, transport()),
      // Starting a retry changes fetch status synchronously; only roster changes and the first answer matter here.
      notifyOnChangeProps: ['data', 'isFetched'],
      retry: false,
    }
  })
  // The LCU can send just -1 (no ban) before the roster is available.
  const ids = createMemo(() => {
    return (query.data ?? []).filter((id) => {
      return id > 0
    })
  })
  const missingTurn = createMemo(() => {
    return transport() && query.isFetched && ids().length === 0 ? banTurn() : null
  })

  createEffect(missingTurn, (turn) => {
    if (turn === null) {
      return undefined
    }

    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let retries = 0

    async function refresh() {
      await client.refetchQueries(BAN_LIST)

      const delay = RETRY_DELAYS_MS[retries]

      if (active && delay !== undefined) {
        retries += 1

        timer = setTimeout(() => {
          void refresh()
        }, delay)
      }
    }

    void refresh()

    return () => {
      active = false
      clearTimeout(timer)
      void client.cancelQueries(BAN_LIST)
    }
  })

  return ids
}

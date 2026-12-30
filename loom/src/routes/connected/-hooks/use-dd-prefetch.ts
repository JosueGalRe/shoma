import { createEffect, createMemo } from 'solid-js'

import { useQuery, useQueryClient } from '@tanstack/solid-query'

import { prefetchDdragonData, useLatestDdragonVersion } from '@/core/http/ddragon'
import { createLcuQueryOptions, regionLocaleDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

export function useDdragonPrefetch() {
  const queryClient = useQueryClient()
  const transport = useSharedLCUTransport()
  const versionQuery = useLatestDdragonVersion()

  const regionLocaleQuery = useQuery(() => {
    return createLcuQueryOptions(regionLocaleDescriptor, transport())
  })

  const prefetchTarget = createMemo(
    () => {
      if (!versionQuery.isSuccess || !regionLocaleQuery.isSuccess || !versionQuery.data || !regionLocaleQuery.data) {
        return null
      }

      return { locale: regionLocaleQuery.data.locale, version: versionQuery.data }
    },
    {
      equals(previous, next) {
        return previous?.version === next?.version && previous?.locale === next?.locale
      },
    },
  )

  createEffect(prefetchTarget, (target) => {
    if (!target) {
      return
    }

    prefetchDdragonData(queryClient, target.version, target.locale)
  })
}

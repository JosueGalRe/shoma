import { createEffect, createMemo } from 'solid-js'

import { useQueryClient } from '@tanstack/solid-query'

import { prefetchLocalizedGameData } from '@/core/http/cdragon'
import { prefetchDdragonData, useLatestDdragonVersion } from '@/core/http/ddragon'
import { currentLanguage } from '@/i18n'

// Prefetch Data Dragon and localized CommunityDragon game-data for Loom's active language.
// Champion, rune, queue, map, and spell copy never depends on the League client's installed locale.
export function useDdragonPrefetch() {
  const queryClient = useQueryClient()
  const versionQuery = useLatestDdragonVersion()

  const prefetchTarget = createMemo(
    () => {
      if (!versionQuery.isSuccess || !versionQuery.data) {
        return null
      }

      return { language: currentLanguage(), version: versionQuery.data }
    },
    {
      equals(previous, next) {
        return previous?.version === next?.version && previous?.language === next?.language
      },
    },
  )

  createEffect(prefetchTarget, (target) => {
    if (!target) {
      return
    }

    prefetchDdragonData(queryClient, target.version, target.language)
    prefetchLocalizedGameData(queryClient, target.version, target.language)
  })
}

import type { Accessor } from 'solid-js'

import { type QueryClient, queryOptions } from '@tanstack/solid-query'

import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { ChampionId } from '@/core/types/branded'
import { currentLanguage } from '@/i18n/use-translation'

import {
  getChampionDetail,
  getChampions,
  getChampionSkins,
  getLatestDdragonVersion,
  getProfileIconUrl,
  getRunes,
} from './fetchers'

import type { ChampionIdType, DdragonLanguage } from './ddragon-types'

type MaybeAccessor<T> = Accessor<T> | T

const DAY_STALE_TIME_MS = 24 * 60 * 60 * 1000

function isAccessor<T>(value: MaybeAccessor<T>): value is Accessor<T> {
  return typeof value === 'function'
}

function readLanguage(value: MaybeAccessor<DdragonLanguage> | undefined): DdragonLanguage {
  if (value === undefined) {
    return currentLanguage()
  }

  return isAccessor(value) ? value() : value
}

function readValue<T>(value: MaybeAccessor<T>): T {
  return isAccessor(value) ? value() : value
}

export function prefetchDdragonData(queryClient: QueryClient, version: string, language: DdragonLanguage): void {
  void queryClient.prefetchQuery({
    queryFn: () => {
      return getChampions(version, language)
    },
    queryKey: ['ddragon', 'champions', version, language] as const,
    staleTime: DAY_STALE_TIME_MS,
  })

  void queryClient.prefetchQuery({
    queryFn: () => {
      return getRunes(version, language)
    },
    queryKey: ['ddragon', 'runes', version, language] as const,
    staleTime: DAY_STALE_TIME_MS,
  })
}

function latestDdragonVersionQueryOptions() {
  return queryOptions({
    queryFn: getLatestDdragonVersion,
    queryKey: ['ddragon', 'latest-version'] as const,
    staleTime: DAY_STALE_TIME_MS,
  })
}

export function profileIconQueryOptions(version: string, iconId: number) {
  return queryOptions({
    queryFn: () => {
      return getProfileIconUrl(version, iconId)
    },
    queryKey: ['ddragon', 'profile-icon', version, iconId] as const,
    staleTime: DAY_STALE_TIME_MS,
  })
}

export function useLatestDdragonVersion() {
  return useQuery(() => {
    return latestDdragonVersionQueryOptions()
  })
}

export function useChampions(language?: MaybeAccessor<DdragonLanguage>) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined,
      queryFn: () => {
        return getChampions(version ?? '', lang)
      },
      queryKey: ['ddragon', 'champions', version, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useRunes(language?: MaybeAccessor<DdragonLanguage>) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined,
      queryFn: () => {
        return getRunes(version ?? '', lang)
      },
      queryKey: ['ddragon', 'runes', version, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useChampionDetail(championKey: MaybeAccessor<string | undefined>, language?: MaybeAccessor<DdragonLanguage>) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const key = readValue(championKey)
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined && typeof key === 'string' && key.length > 0,
      queryFn: () => {
        return getChampionDetail(version ?? '', key ?? '', lang)
      },
      queryKey: ['ddragon', 'champion-detail', version, key, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useChampionSkins(
  championId: MaybeAccessor<ChampionIdType | undefined>,
  language?: MaybeAccessor<DdragonLanguage>,
) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const id = readValue(championId)
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined && typeof id === 'number',
      queryFn: () => {
        return getChampionSkins(version ?? '', id ?? ChampionId(-1), lang)
      },
      queryKey: ['ddragon', 'champion-skins', version, id, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

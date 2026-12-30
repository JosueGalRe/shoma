import type { Accessor } from 'solid-js'

import { type QueryClient, queryOptions, useQuery } from '@tanstack/solid-query'

import { ChampionId } from '@/core/types/branded'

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

const DEFAULT_LANGUAGE: DdragonLanguage = 'en'
const DAY_STALE_TIME_MS = 24 * 60 * 60 * 1000

function isAccessor<T>(value: MaybeAccessor<T>): value is Accessor<T> {
  return typeof value === 'function'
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

export function useChampions(language: MaybeAccessor<DdragonLanguage> = DEFAULT_LANGUAGE) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const lang = readValue(language)

    return {
      enabled: versionQuery.isSuccess,
      queryFn: () => {
        return getChampions(versionQuery.data ?? '', lang)
      },
      queryKey: ['ddragon', 'champions', versionQuery.data, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useRunes(language: MaybeAccessor<DdragonLanguage> = DEFAULT_LANGUAGE) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const lang = readValue(language)

    return {
      enabled: versionQuery.isSuccess,
      queryFn: () => {
        return getRunes(versionQuery.data ?? '', lang)
      },
      queryKey: ['ddragon', 'runes', versionQuery.data, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useChampionDetail(
  championKey: MaybeAccessor<string | undefined>,
  language: MaybeAccessor<DdragonLanguage> = DEFAULT_LANGUAGE,
) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const key = readValue(championKey)
    const lang = readValue(language)

    return {
      enabled: versionQuery.isSuccess && typeof key === 'string' && key.length > 0,
      queryFn: () => {
        return getChampionDetail(versionQuery.data ?? '', key ?? '', lang)
      },
      queryKey: ['ddragon', 'champion-detail', versionQuery.data, key, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useChampionSkins(
  championId: MaybeAccessor<ChampionIdType | undefined>,
  language: MaybeAccessor<DdragonLanguage> = DEFAULT_LANGUAGE,
) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const id = readValue(championId)
    const lang = readValue(language)

    return {
      enabled: versionQuery.isSuccess && typeof id === 'number',
      queryFn: () => {
        return getChampionSkins(versionQuery.data ?? '', id ?? ChampionId(-1), lang)
      },
      queryKey: ['ddragon', 'champion-skins', versionQuery.data, id, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

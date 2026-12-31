import type { Accessor } from 'solid-js'

import { useLatestDdragonVersion } from '@/core/http/ddragon/hooks'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { currentLanguage } from '@/i18n/use-translation'

import {
  getLocalizedChampionAbilities,
  getLocalizedMaps,
  getLocalizedPerks,
  getLocalizedPerkStyles,
  getLocalizedQueues,
  getLocalizedSummonerSpells,
} from './cdragon-fetchers'

import type { QueryClient } from '@tanstack/solid-query'

type MaybeAccessor<T> = Accessor<T> | T

const DAY_STALE_TIME_MS = 24 * 60 * 60 * 1000

function isAccessor<T>(value: MaybeAccessor<T>): value is Accessor<T> {
  return typeof value === 'function'
}

function readLanguage(value: MaybeAccessor<string> | undefined): string {
  if (value === undefined) {
    return currentLanguage()
  }

  return isAccessor(value) ? value() : value
}

function readValue<T>(value: MaybeAccessor<T>): T {
  return isAccessor(value) ? value() : value
}

export function prefetchLocalizedGameData(queryClient: QueryClient, version: string, language: string): void {
  void queryClient.prefetchQuery({
    queryFn: () => {
      return getLocalizedQueues(language)
    },
    queryKey: ['cdragon', 'queues', version, language] as const,
    staleTime: DAY_STALE_TIME_MS,
  })

  void queryClient.prefetchQuery({
    queryFn: () => {
      return getLocalizedMaps(language)
    },
    queryKey: ['cdragon', 'maps', version, language] as const,
    staleTime: DAY_STALE_TIME_MS,
  })

  void queryClient.prefetchQuery({
    queryFn: () => {
      return getLocalizedSummonerSpells(language)
    },
    queryKey: ['cdragon', 'summoner-spells', version, language] as const,
    staleTime: DAY_STALE_TIME_MS,
  })

  void queryClient.prefetchQuery({
    queryFn: () => {
      return getLocalizedPerks(language)
    },
    queryKey: ['cdragon', 'perks', version, language] as const,
    staleTime: DAY_STALE_TIME_MS,
  })

  void queryClient.prefetchQuery({
    queryFn: () => {
      return getLocalizedPerkStyles(language)
    },
    queryKey: ['cdragon', 'perk-styles', version, language] as const,
    staleTime: DAY_STALE_TIME_MS,
  })
}

export function useLocalizedQueues(language?: MaybeAccessor<string>) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined,
      queryFn: () => {
        return getLocalizedQueues(lang)
      },
      queryKey: ['cdragon', 'queues', version, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useLocalizedMaps(language?: MaybeAccessor<string>) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined,
      queryFn: () => {
        return getLocalizedMaps(lang)
      },
      queryKey: ['cdragon', 'maps', version, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useLocalizedSummonerSpells(language?: MaybeAccessor<string>) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined,
      queryFn: () => {
        return getLocalizedSummonerSpells(lang)
      },
      queryKey: ['cdragon', 'summoner-spells', version, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useLocalizedPerks(language?: MaybeAccessor<string>) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined,
      queryFn: () => {
        return getLocalizedPerks(lang)
      },
      queryKey: ['cdragon', 'perks', version, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useLocalizedPerkStyles(language?: MaybeAccessor<string>) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined,
      queryFn: () => {
        return getLocalizedPerkStyles(lang)
      },
      queryKey: ['cdragon', 'perk-styles', version, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

export function useLocalizedChampionAbilities(
  championId: MaybeAccessor<number>,
  enabled: MaybeAccessor<boolean> = true,
  language?: MaybeAccessor<string>,
) {
  const versionQuery = useLatestDdragonVersion()

  return useQuery(() => {
    const id = readValue(championId)
    const isEnabled = readValue(enabled)
    const lang = readLanguage(language)
    const version = readQueryData(versionQuery)

    return {
      enabled: version !== undefined && isEnabled && id > 0,
      queryFn: () => {
        return getLocalizedChampionAbilities(id, lang)
      },
      queryKey: ['cdragon', 'champion-abilities', version, id, lang] as const,
      staleTime: DAY_STALE_TIME_MS,
    }
  })
}

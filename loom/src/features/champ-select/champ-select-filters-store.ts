import { createPersistedStore } from '@/core/state/create-persisted-store'
import { isRecord } from '@/lib/type-guards'

import type { ChampionSort } from './components/picker-types'

export const CHAMPION_FILTER_POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as const
export type ChampionFilterPosition = (typeof CHAMPION_FILTER_POSITIONS)[number]

export interface ChampSelectFiltersStoreState {
  position: ChampionFilterPosition | null
  sort: ChampionSort
}

export interface ChampSelectFiltersStoreActions {
  reset: () => void
  setPosition: (position: ChampionFilterPosition | null) => void
  setSort: (sort: ChampionSort) => void
}

export type ChampSelectFiltersStore = ChampSelectFiltersStoreState & ChampSelectFiltersStoreActions

export const initialChampSelectFiltersState: ChampSelectFiltersStoreState = {
  position: null,
  sort: 'name',
}

export function normalizeChampionFilterPosition(value: unknown): ChampionFilterPosition | null {
  return (
    CHAMPION_FILTER_POSITIONS.find((lane) => {
      return lane === value
    }) ?? null
  )
}

export function normalizeChampionSort(value: unknown): ChampionSort {
  if (value === 'favorite' || value === 'mastery' || value === 'name') {
    return value
  }

  return initialChampSelectFiltersState.sort
}

function migrateChampSelectFiltersStore(persistedState: unknown): Partial<ChampSelectFiltersStoreState> {
  const state = isRecord(persistedState) ? persistedState : undefined

  return {
    position: normalizeChampionFilterPosition(state?.position),
    sort: normalizeChampionSort(state?.sort),
  }
}

export const useChampSelectFiltersStore = createPersistedStore<ChampSelectFiltersStore>(
  (set) => {
    return {
      ...initialChampSelectFiltersState,
      reset() {
        set({ ...initialChampSelectFiltersState })
      },
      setPosition(position) {
        set({ position: normalizeChampionFilterPosition(position) })
      },
      setSort(sort) {
        set({ sort: normalizeChampionSort(sort) })
      },
    }
  },
  {
    migrate: migrateChampSelectFiltersStore,
    name: 'shoma:champ-select-filters',
    partialize: (state) => {
      return {
        position: normalizeChampionFilterPosition(state.position),
        sort: normalizeChampionSort(state.sort),
      }
    },
    storage: 'localStorage',
    version: 1,
  },
)

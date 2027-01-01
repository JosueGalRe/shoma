import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function createMemoryStorage(initialEntries: Record<string, string> = {}): Storage {
  const entries = new Map<string, string>(Object.entries(initialEntries))

  return {
    clear() {
      entries.clear()
    },
    getItem(key) {
      return entries.get(key) ?? null
    },
    key(index) {
      return [...entries.keys()][index] ?? null
    },
    get length() {
      return entries.size
    },
    removeItem(key) {
      entries.delete(key)
    },
    setItem(key, value) {
      entries.set(key, value)
    },
  }
}

async function loadFiltersStore(storage: Storage) {
  vi.resetModules()
  vi.stubGlobal('localStorage', storage)

  return import('./champ-select-filters-store')
}

describe('champ select filters store', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('starts with default filters when storage is empty', async () => {
    const storage = createMemoryStorage()
    const { useChampSelectFiltersStore } = await loadFiltersStore(storage)

    expect(useChampSelectFiltersStore.getState()).toMatchObject({
      position: null,
      sort: 'name',
    })
  })

  it('persists position and sort across reloads', async () => {
    const storage = createMemoryStorage()
    const first = await loadFiltersStore(storage)

    first.useChampSelectFiltersStore.getState().setPosition('MIDDLE')
    first.useChampSelectFiltersStore.getState().setSort('mastery')

    const second = await loadFiltersStore(storage)

    expect(second.useChampSelectFiltersStore.getState()).toMatchObject({
      position: 'MIDDLE',
      sort: 'mastery',
    })

    second.useChampSelectFiltersStore.getState().setPosition(null)
    second.useChampSelectFiltersStore.getState().setSort('favorite')

    const third = await loadFiltersStore(storage)

    expect(third.useChampSelectFiltersStore.getState()).toMatchObject({
      position: null,
      sort: 'favorite',
    })
  })

  it('falls back to defaults when persisted storage is malformed or has invalid values', async () => {
    const corruptStorage = createMemoryStorage({ 'shoma:champ-select-filters': '{invalid-json' })
    const fromCorrupt = await loadFiltersStore(corruptStorage)

    expect(fromCorrupt.useChampSelectFiltersStore.getState()).toMatchObject({
      position: null,
      sort: 'name',
    })

    const invalidVersionStorage = createMemoryStorage({
      'shoma:champ-select-filters': JSON.stringify({
        state: { position: 'INVALID_LANE', sort: 'invalid-sort' },
        version: 0,
      }),
    })
    const fromMigration = await loadFiltersStore(invalidVersionStorage)

    expect(fromMigration.useChampSelectFiltersStore.getState()).toMatchObject({
      position: null,
      sort: 'name',
    })

    const tamperedSameVersion = createMemoryStorage({
      'shoma:champ-select-filters': JSON.stringify({
        state: { position: 'INVALID_LANE', sort: 'invalid-sort' },
        version: 1,
      }),
    })
    const { normalizeChampionFilterPosition, normalizeChampionSort, useChampSelectFiltersStore } =
      await loadFiltersStore(tamperedSameVersion)
    const state = useChampSelectFiltersStore.getState()

    expect(normalizeChampionFilterPosition(state.position)).toBeNull()
    expect(normalizeChampionSort(state.sort)).toBe('name')
  })
})

import { For, Show } from '@solidjs/web'
import { createEffect, createMemo, createSignal } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { Select } from '@shoma/ui/select'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { onCompactViewport } from '@/components/layout/visual-viewport'
import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import {
  championMasteryDescriptor,
  createLcuQueryOptions,
  favoriteChampionsDescriptor,
  recommendedChampionPositionsDescriptor,
} from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { BRAVERY_CHAMPION_ID, BRAVERY_TILE_URL } from '@/features/champ-select/arena'
import { ROLE_ICONS, ROLE_LABELS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'

import {
  CHAMPION_FILTER_POSITIONS,
  normalizeChampionFilterPosition,
  normalizeChampionSort,
  useChampSelectFiltersStore,
} from '../champ-select-filters-store'
import { readQueryData } from '../query-utils'

import { ChampionSearchSheet } from './champion-search-sheet'
import { searchChampions, sortChampions } from './picker-utils'
import { SortSheet } from './sort-sheet'

import type { ChampionGridProps } from './picker-types'

const ANY_POSITION = 'ANY'

// Figma "Select Champion": a name search over the champions, and the client's orders beside it. A search ranks by match,
// As the client's ignores the order. Not in the Figma: the client's position filter, by the lanes the LCU recommends
// Each champion for (/lol-perks/v1/recommended-champion-positions)
export function ChampionGrid(props: ChampionGridProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const filters = useChampSelectFiltersStore()
  const [search, setSearch] = createSignal('')
  const sort = () => {
    return normalizeChampionSort(filters.sort)
  }
  const sortLabel = () => {
    const current = sort()

    return t(current === 'name' ? 'lobby.quickPlay.sortBy' : `lobby.quickPlay.sortedBy.${current}`)
  }
  const [isSearchOpen, setIsSearchOpen] = createSignal(false)
  const [isSortOpen, setIsSortOpen] = createSignal(false)
  const position = () => {
    return normalizeChampionFilterPosition(filters.position)
  }
  const [searchRow, setSearchRow] = createSignal<HTMLDivElement | null>(null)

  const masteryQuery = useQuery(() => {
    return createLcuQueryOptions(championMasteryDescriptor, transport())
  })
  const favoritesQuery = useQuery(() => {
    return createLcuQueryOptions(favoriteChampionsDescriptor, transport())
  })
  const positionsQuery = useQuery(() => {
    return createLcuQueryOptions(recommendedChampionPositionsDescriptor, transport())
  })

  // The keyboard leaves room for little more than the field and what it finds: as it opens over it, and only then, the field
  // Goes to the top. What scrolls after that is up to the player
  createEffect(searchRow, (row) => {
    if (!row) {
      return undefined
    }

    return onCompactViewport(() => {
      if (row.querySelector('input') === document.activeElement) {
        row.scrollIntoView({ block: 'start' })
      }
    })
  })

  const positionOptions = createMemo(() => {
    return [
      { icon: ROLE_ICONS.FILL, label: t('lobby.quickPlay.allPositions'), value: ANY_POSITION },
      ...CHAMPION_FILTER_POSITIONS.map((lane) => {
        return { icon: ROLE_ICONS[lane], label: t(ROLE_LABELS[lane]), value: lane }
      }),
    ]
  })
  const inPosition = createMemo(() => {
    const currentPosition = position()
    const positions = readQueryData(positionsQuery)

    return currentPosition
      ? props.options.filter((option) => {
          return positions?.[option.id]?.includes(currentPosition) === true
        })
      : props.options
  })
  const champions = createMemo(() => {
    return sortChampions(inPosition(), sort(), {
      favorites: readQueryData(favoritesQuery) ?? new Set(),
      mastery: readQueryData(masteryQuery) ?? new Map(),
    })
  })
  const shown = createMemo(() => {
    return searchChampions(champions(), search())
  })

  return (
    <>
      <div ref={setSearchRow} {...attrs(styles.searchRow)}>
        <TextField
          aria-label={t('lobby.quickPlay.search')}
          clearLabel={t('lobby.quickPlay.clearSearch')}
          enterkeyhint="search"
          // A small phone has no room for the whole of it
          placeholder={t('lobby.quickPlay.searchSheet')}
          start={
            props.suggests ? (
              <IconButton
                aria-haspopup="dialog"
                aria-label={t('lobby.quickPlay.searchSuggestions')}
                size="small"
                style={styles.suggest}
                onClick={() => {
                  setIsSearchOpen(true)
                }}
              >
                <Icon name="search" size={20} />
              </IconButton>
            ) : undefined
          }
          style={styles.search}
          value={search()}
          onValueChange={setSearch}
        />

        <Select
          iconOnly
          aria-label={t('lobby.quickPlay.position')}
          options={positionOptions()}
          value={position() ?? ANY_POSITION}
          onValueChange={(picked) => {
            filters.setPosition(normalizeChampionFilterPosition(picked))
          }}
        />

        <IconButton
          aria-label={sortLabel()}
          style={styles.sort}
          onClick={() => {
            setIsSortOpen(true)
          }}
        >
          <Icon name="sort" />

          <span aria-hidden="true" {...attrs(text.marcellus11, styles.sortBadge, sort() === 'name' && styles.sortBadgeHidden)}>
            1
          </span>
        </IconButton>
      </div>

      <ScrollArea contentStyle={[styles.content, props.onInfo && styles.contentWithInfo]} style={styles.scroll}>
        <Show when={props.isLoaded && shown().length === 0}>
          <p {...attrs(text.body3, styles.empty)}>{t('lobby.quickPlay.noChampions')}</p>
        </Show>

        <TileGroup
          aria-label={t('lobby.quickPlay.champion')}
          style={styles.grid}
          value={props.value > 0 || props.value === BRAVERY_CHAMPION_ID ? [String(props.value)] : []}
          onValueChange={(values) => {
            const picked = Number(values[0])

            // Tapping the picked champion again keeps it
            if (picked > 0 || picked === BRAVERY_CHAMPION_ID) {
              props.onPick(picked)
            }
          }}
        >
          {/* As the client's grid: Valentía first, once the search leaves more than one champion */}
          <Show when={props.bravery && shown().length > 1 ? props.bravery : undefined}>
            {(braveryLabel) => {
              return <Tile image={BRAVERY_TILE_URL} label={braveryLabel()} value={String(BRAVERY_CHAMPION_ID)} />
            }}
          </Show>

          <For each={shown()}>
            {(champion) => {
              return (
                <Show
                  when={props.onInfo}
                  fallback={
                    <Tile
                      disabled={props.disabledIds?.has(champion.id)}
                      image={communityDragonGameDataUrl(`/lol-game-data/assets/v1/champion-icons/${champion.id}.png`)}
                      label={champion.name}
                      value={String(champion.id)}
                    />
                  }
                >
                  {(onInfo) => {
                    return (
                      <Tile
                        disabled={props.disabledIds?.has(champion.id)}
                        image={communityDragonGameDataUrl(`/lol-game-data/assets/v1/champion-icons/${champion.id}.png`)}
                        infoLabel={t('champSelect.abilities.about', { name: champion.name })}
                        label={champion.name}
                        value={String(champion.id)}
                        onInfoClick={(event) => {
                          if (event.currentTarget instanceof HTMLElement) {
                            onInfo()(champion.id, event.currentTarget)
                          }
                        }}
                      />
                    )
                  }}
                </Show>
              )
            }}
          </For>
        </TileGroup>
      </ScrollArea>

      <Show when={props.suggests}>
        <ChampionSearchSheet
          champions={champions()}
          isLoaded={props.isLoaded}
          open={isSearchOpen()}
          search={search()}
          onOpenChange={setIsSearchOpen}
          onSearch={setSearch}
        />
      </Show>

      <SortSheet
        open={isSortOpen()}
        sort={sort()}
        sorts={[
          { label: t('lobby.quickPlay.sorts.name'), value: 'name' },
          { label: t('lobby.quickPlay.sorts.mastery'), value: 'mastery' },
          { label: t('lobby.quickPlay.sorts.favorite'), value: 'favorite' },
        ]}
        onApply={(nextSort) => {
          filters.setSort(nextSort)
        }}
        onOpenChange={setIsSortOpen}
      />
    </>
  )
}

const styles = create({
  // Room for the picked tile's ring, which reaches past the tile
  content: {
    paddingBlock: 6,
    paddingInline: 16,
  },
  // And for the info badges, which reach further
  contentWithInfo: {
    paddingBlock: 16,
    paddingInline: 16,
  },
  empty: {
    color: color.textSecondary,
    margin: 0,
    textAlign: 'center',
  },
  // 80px square tiles adapting cleanly to the available width (3 cols on compact phones, 4 on wide phones, 5+ on desktop)
  grid: {
    columnGap: 12,
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, 80px)',
    justifyContent: 'center',
    rowGap: 16,
  },
  scroll: {
    flexGrow: 1,
    marginBlockEnd: -16,
    marginInline: -24,
  },
  search: {
    flexGrow: 1,
    minWidth: 0,
  },
  // Figma: the search and the sort button, 8 apart; the position filter goes between them
  searchRow: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: 8,
    scrollMarginBlockStart: 8,
  },
  sort: {
    position: 'relative',
  },
  // Figma (159:14118): how many orders are on, over the button's corner, while it isn't the default one
  sortBadge: {
    alignItems: 'center',
    backgroundColor: color.accent,
    borderRadius: '50%',
    color: color.text,
    display: 'flex',
    height: 24,
    justifyContent: 'center',
    pointerEvents: 'none',
    position: 'absolute',
    right: -10,
    top: -10,
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
    width: 24,
  },
  sortBadgeHidden: {
    opacity: 0,
  },
  // Closer to the box's edge and to the text, which has little room left on a small phone
  suggest: {
    marginInlineEnd: -4,
    marginInlineStart: -10,
  },
})

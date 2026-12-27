import { useState } from 'react'

import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { Select } from '@shoma/ui/select'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import {
  championMasteryDescriptor,
  createLcuQueryOptions,
  favoriteChampionsDescriptor,
  recommendedChampionPositionsDescriptor,
} from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { BRAVERY_CHAMPION_ID, BRAVERY_TILE_URL } from '@/features/champ-select/arena'
import { ROLE_ICONS } from '@/features/lobby/role-icons'

import { ChampionSearchSheet } from './champion-search-sheet'
import { searchChampions, sortChampions } from './picker-utils'
import { SortSheet } from './sort-sheet'

import type { ChampionGridProps, ChampionOption, ChampionSort } from './picker-types'
import type { TileInfoProps } from '@shoma/ui/tile-info'

const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as const
const ANY_POSITION = 'ANY'

// Figma "Select Champion": a name search over the champions, and the client's orders beside it. A search ranks by match,
// As the client's ignores the order. Not in the Figma: the client's position filter, by the lanes the LCU recommends
// Each champion for (/lol-perks/v1/recommended-champion-positions)
export function ChampionGrid({
  bravery,
  disabledIds,
  isLoaded,
  onInfo,
  onPick,
  options,
  suggests = false,
  value,
}: ChampionGridProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<ChampionSort>('name')
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [isSortOpen, setIsSortOpen] = useState(false)
  const [position, setPosition] = useState<(typeof POSITIONS)[number] | null>(null)
  const mastery = useQuery(createLcuQueryOptions(championMasteryDescriptor, transport)).data
  const favorites = useQuery(createLcuQueryOptions(favoriteChampionsDescriptor, transport)).data
  const positions = useQuery(createLcuQueryOptions(recommendedChampionPositionsDescriptor, transport)).data
  const positionOptions = [
    { icon: ROLE_ICONS.FILL, label: t('lobby.quickPlay.allPositions'), value: ANY_POSITION },
    ...POSITIONS.map((lane) => {
      return { icon: ROLE_ICONS[lane], label: t(`lobby.roles.${lane.toLowerCase()}`), value: lane }
    }),
  ]
  const inPosition = position
    ? options.filter((option) => {
        return positions?.[option.id]?.includes(position) === true
      })
    : options
  const champions = sortChampions(inPosition, sort, {
    favorites: favorites ?? new Set(),
    mastery: mastery ?? new Map(),
  })
  const shown = searchChampions(champions, search)

  function readInfo({ id, name }: ChampionOption): TileInfoProps {
    return onInfo
      ? {
          infoLabel: t('champSelect.abilities.about', { name }),
          onInfoClick: ({ currentTarget }) => {
            onInfo(id, currentTarget)
          },
        }
      : {}
  }

  return (
    <>
      <div ref={keepOverKeyboard} {...props(styles.searchRow)}>
        <TextField
          aria-label={t('lobby.quickPlay.search')}
          clearLabel={t('lobby.quickPlay.clearSearch')}
          // A small phone has no room for the whole of it
          placeholder={t('lobby.quickPlay.searchSheet')}
          enterKeyHint="search"
          start={
            suggests ? (
              <IconButton
                aria-haspopup="dialog"
                aria-label={t('lobby.quickPlay.searchSuggestions')}
                size="small"
                style={styles.suggest}
                onClick={() => {
                  setIsSearchOpen(true)
                }}
              >
                <Search aria-hidden size={20} strokeWidth={1.5} />
              </IconButton>
            ) : undefined
          }
          style={styles.search}
          value={search}
          onValueChange={setSearch}
        />

        <Select
          iconOnly
          aria-label={t('lobby.quickPlay.position')}
          options={positionOptions}
          value={position ?? ANY_POSITION}
          onValueChange={(picked) => {
            setPosition(
              POSITIONS.find((lane) => {
                return lane === picked
              }) ?? null,
            )
          }}
        />

        <IconButton
          aria-label={t(sort === 'name' ? 'lobby.quickPlay.sortBy' : `lobby.quickPlay.sortedBy.${sort}`)}
          style={styles.sort}
          onClick={() => {
            setIsSortOpen(true)
          }}
        >
          <Icon name="sort" />

          <span aria-hidden {...props(text.marcellus11, styles.sortBadge, sort === 'name' && styles.sortBadgeHidden)}>
            1
          </span>
        </IconButton>
      </div>

      <ScrollArea contentStyle={[styles.content, onInfo && styles.contentWithInfo]} style={styles.scroll}>
        {isLoaded && shown.length === 0 ? <p {...props(text.body3, styles.empty)}>{t('lobby.quickPlay.noChampions')}</p> : null}

        <TileGroup
          aria-label={t('lobby.quickPlay.champion')}
          style={styles.grid}
          value={value > 0 || value === BRAVERY_CHAMPION_ID ? [String(value)] : []}
          onValueChange={(values) => {
            const picked = Number(values[0])

            // Tapping the picked champion again keeps it
            if (picked > 0 || picked === BRAVERY_CHAMPION_ID) {
              onPick(picked)
            }
          }}
        >
          {/* As the client's grid: Valentía first, once the search leaves more than one champion */}
          {bravery && shown.length > 1 ? (
            <Tile image={BRAVERY_TILE_URL} label={bravery} value={String(BRAVERY_CHAMPION_ID)} />
          ) : null}

          {shown.map((champion) => {
            return (
              <Tile
                key={champion.id}
                disabled={disabledIds?.has(champion.id)}
                image={communityDragonGameDataUrl(`/lol-game-data/assets/v1/champion-icons/${champion.id}.png`)}
                label={champion.name}
                value={String(champion.id)}
                {...readInfo(champion)}
              />
            )
          })}
        </TileGroup>
      </ScrollArea>

      {suggests ? (
        <ChampionSearchSheet
          champions={champions}
          isLoaded={isLoaded}
          open={isSearchOpen}
          search={search}
          onOpenChange={setIsSearchOpen}
          onSearch={setSearch}
        />
      ) : null}

      <SortSheet
        open={isSortOpen}
        sort={sort}
        sorts={[
          { label: t('lobby.quickPlay.sorts.name'), value: 'name' },
          { label: t('lobby.quickPlay.sorts.mastery'), value: 'mastery' },
          { label: t('lobby.quickPlay.sorts.favorite'), value: 'favorite' },
        ]}
        onApply={setSort}
        onOpenChange={setIsSortOpen}
      />
    </>
  )
}

// The keyboard leaves room for little more than the field and what it finds: as it opens over it, and only then, the field
// Goes to the top. What scrolls after that is up to the player
function keepOverKeyboard(row: HTMLElement | null) {
  let wasShort = isShortScreen()

  function handleResize() {
    const isShort = isShortScreen()

    if (isShort && !wasShort && row?.querySelector('input') === document.activeElement) {
      row?.scrollIntoView({ block: 'start' })
    }

    wasShort = isShort
  }

  globalThis.addEventListener('resize', handleResize)

  return () => {
    globalThis.removeEventListener('resize', handleResize)
  }
}

// As the styles' `max-height: 500px`
function isShortScreen(): boolean {
  return globalThis.innerHeight <= 500
}

const styles = create({
  // Room for the picked tile's ring, which reaches past the tile
  content: {
    paddingBlock: 6,
  },
  // And for the info badges, which reach further
  contentWithInfo: {
    paddingBlock: 16,
  },
  empty: {
    color: color.textSecondary,
    margin: 0,
    textAlign: 'center',
  },
  // Figma: 80px tiles three to a row, 16 apart, centered
  grid: {
    display: 'grid',
    gap: 16,
    gridTemplateColumns: 'repeat(3, 80px)',
    justifyContent: 'center',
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

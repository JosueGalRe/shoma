import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { isSkinOwned } from '@/core/lcu/parsers/skins'
import { championSkinsDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { useTranslation } from '@/i18n'
import { rankedSearch, rankName } from '@/lib/fuzzy-search-utils'

import type { QuickPlaySkinGridProps } from './quick-play-screen-types'

// Figma "Select Cosmetic": a name search over the picked champion's skins the player owns, two to a row
export function QuickPlaySkinGrid(props: QuickPlaySkinGridProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const [search, setSearch] = createSignal('')
  const skinsQuery = useQuery(() => {
    const currentTransport = transport()

    return {
      ...createLcuQueryOptions(championSkinsDescriptor(props.summonerId ?? 0, props.championId), currentTransport),
      enabled: Boolean(currentTransport && props.summonerId && props.championId > 0),
    }
  })
  const skins = createMemo(() => {
    return (readQueryData(skinsQuery) ?? []).filter(isSkinOwned)
  })
  const shown = createMemo(() => {
    const currentSkins = skins()
    const currentSearch = search()

    return currentSearch.trim()
      ? rankedSearch({
          items: currentSkins,
          limit: currentSkins.length,
          query: currentSearch,
          rankItem: (query, skin) => {
            return rankName(query, skin.name)
          },
        })
      : currentSkins
  })

  return (
    <>
      <TextField
        aria-label={t('lobby.quickPlay.searchSkins')}
        clearLabel={t('lobby.quickPlay.clearSearch')}
        enterkeyhint="search"
        placeholder={t('lobby.quickPlay.searchSkins')}
        style={styles.search}
        value={search()}
        onValueChange={setSearch}
      />

      <ScrollArea contentStyle={styles.content} style={styles.scroll}>
        <Show when={skinsQuery.isSuccess && shown().length === 0}>
          <p {...attrs(text.body3, styles.empty)}>{t('lobby.quickPlay.noSkins')}</p>
        </Show>

        <TileGroup
          aria-label={t('lobby.quickPlay.cosmeticsTab')}
          style={styles.grid}
          value={[String(props.skinId)]}
          onValueChange={(values) => {
            const picked = Number(values[0])

            if (picked > 0) {
              props.onPick(picked)
            }
          }}
        >
          <For each={shown()}>
            {(skin) => {
              return (
                <Tile
                  image={communityDragonGameDataUrl(skin.splashPath)}
                  label={skin.name}
                  size="large"
                  style={styles.tile}
                  value={String(skin.id)}
                />
              )
            }}
          </For>
        </TileGroup>
      </ScrollArea>
    </>
  )
}

const styles = create({
  content: {
    paddingBlock: 6,
    paddingInline: 24,
  },
  empty: {
    color: color.textSecondary,
    margin: 0,
    textAlign: 'center',
  },
  // Figma: 175 by 105, 14 apart; narrower on a small phone
  grid: {
    display: 'grid',
    gap: 14,
    gridTemplateColumns: 'repeat(2, minmax(0, 175px))',
    justifyContent: 'center',
  },
  scroll: {
    flexGrow: 1,
    marginBlockEnd: -16,
    marginInline: -24,
  },
  search: {
    flexShrink: 0,
  },
  tile: {
    aspectRatio: '175 / 105',
    height: 'auto',
    width: '100%',
  },
})

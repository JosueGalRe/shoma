import { Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { text } from '@shoma/ui/text'
import { TextField } from '@shoma/ui/text-field'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { championSkinsDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { readQueryData } from '@/features/champ-select/query-utils'
import { useTranslation } from '@/i18n'
import { rankedSearch, rankName } from '@/lib/fuzzy-search-utils'

import { SkinCarousel } from './skin-carousel'

import type { SkinPanelProps } from './champ-select-screen-types'

// Figma "Cosmetic Selection": once the champion is locked, a search over its skins the player owns and the carousel.
// The skin in the middle is the one taken into the game, as in the client, so there is nothing to confirm
export function SkinPanel(props: SkinPanelProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const toast = useToast()
  const [search, setSearch] = createSignal('')

  const local = createMemo(() => {
    return props.champSelect.team.find((member) => {
      return member.cellId === props.champSelect.localPlayerCellId
    })
  })
  const summonerId = createMemo(() => {
    return local()?.summonerId ?? 0
  })
  const championId = createMemo(() => {
    return local()?.championId ?? 0
  })
  const skinsQuery = useQuery(() => {
    const currentTransport = transport()
    const currentSummonerId = summonerId()
    const currentChampionId = championId()

    return {
      ...createLcuQueryOptions(championSkinsDescriptor(currentSummonerId, currentChampionId), currentTransport),
      enabled: Boolean(currentTransport && currentSummonerId && currentChampionId > 0),
    }
  })
  const skins = createMemo(() => {
    return readQueryData(skinsQuery) ?? []
  })
  const value = () => {
    return props.champSelect.selection.skinId || championId() * 1000
  }
  const shown = createMemo(() => {
    const query = search()
    const currentSkins = skins()

    return query.trim()
      ? rankedSearch({
          items: currentSkins,
          limit: currentSkins.length,
          query,
          rankItem: (term, skin) => {
            return rankName(term, skin.name)
          },
        })
      : currentSkins
  })

  return (
    <div {...attrs(styles.root)}>
      <p {...attrs(text.marcellus16, styles.subtitle)}>{t('champSelect.cosmetics')}</p>

      <TextField
        aria-label={t('lobby.quickPlay.searchSkins')}
        clearLabel={t('lobby.quickPlay.clearSearch')}
        enterkeyhint="search"
        placeholder={t('lobby.quickPlay.searchSkins')}
        style={styles.search}
        value={search()}
        onValueChange={setSearch}
      />

      <Show when={skinsQuery.isSuccess && shown().length === 0}>
        <p {...attrs(text.body3, styles.empty)}>{t('lobby.quickPlay.noSkins')}</p>
      </Show>

      <SkinCarousel
        label={t('champSelect.cosmetics')}
        skins={shown()}
        value={value()}
        onPick={(skinId) => {
          void props.champSelect.changeSelection({ selectedSkinId: skinId }).then((ok) => {
            if (!ok) {
              toast.add({ title: t('errors.generic'), type: 'error' })
            }
          })
        }}
      />
    </div>
  )
}

const styles = create({
  empty: {
    color: color.textSecondary,
    margin: 0,
    textAlign: 'center',
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 32,
    minHeight: 0,
    paddingBlock: 16,
    paddingInline: 24,
  },
  search: {
    flexShrink: 0,
  },
  subtitle: {
    color: color.text,
    margin: 0,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
})

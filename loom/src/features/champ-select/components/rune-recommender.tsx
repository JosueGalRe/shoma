import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import {
  localizePerks,
  localizePerkStyles,
  localizeRecommendedPages,
  localizeSummonerSpells,
  useLocalizedPerks,
  useLocalizedPerkStyles,
  useLocalizedSummonerSpells,
} from '@/core/http/cdragon'
import {
  createLcuQueryOptions,
  perksDescriptor,
  perkStylesDescriptor,
  recommendedChampionPositionsDescriptor,
  recommendedPagesDescriptor,
  summonerSpellsDescriptor,
} from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useTranslation } from '@/i18n'

import { readQueryData } from '../query-utils'

import { RecommendedRunePage } from './recommended-rune-page'

import type { RuneRecommenderProps } from './picker-types'
import type { Perk } from '@/core/lcu/parsers/perks'

const SUMMONERS_RIFT = 11

// Figma "Recommender" (211:13372): the client's recommended pages for the option's champion and position, each with
// The spells it suggests. CONFIRM puts the page and its spells on the option
export function RuneRecommender(props: RuneRecommenderProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  // As the client does without a position: the champion's usual one on Summoner's Rift, NONE on the other maps
  const needsLane = createMemo(() => {
    return props.position === '' && props.mapId === SUMMONERS_RIFT
  })
  const lanesQuery = useQuery(() => {
    const currentTransport = transport()

    return {
      ...createLcuQueryOptions(recommendedChampionPositionsDescriptor, currentTransport),
      enabled: Boolean(currentTransport && props.open && needsLane()),
    }
  })
  const lane = createMemo(() => {
    return props.position || (needsLane() && readQueryData(lanesQuery)?.[props.championId]?.[0]) || 'NONE'
  })
  const isLaneComing = createMemo(() => {
    return needsLane() && lanesQuery.isLoading
  })
  const pagesQuery = useQuery(() => {
    const currentTransport = transport()
    const currentMapId = props.mapId

    return {
      ...createLcuQueryOptions(recommendedPagesDescriptor(props.championId, lane(), currentMapId ?? 0), currentTransport),
      enabled: Boolean(currentTransport && props.open && props.championId > 0 && currentMapId) && !isLaneComing(),
    }
  })
  // What it's asking again may be another answer by now
  const isRefreshing = createMemo(() => {
    return pagesQuery.isFetching || (needsLane() && lanesQuery.isFetching)
  })
  const perkStylesQuery = useQuery(() => {
    return createLcuQueryOptions(perkStylesDescriptor, transport())
  })
  const perksQuery = useQuery(() => {
    return createLcuQueryOptions(perksDescriptor, transport())
  })
  const spellsQuery = useQuery(() => {
    return createLcuQueryOptions(summonerSpellsDescriptor, transport())
  })
  const localizedPerkStylesQuery = useLocalizedPerkStyles()
  const localizedPerksQuery = useLocalizedPerks()
  const localizedSpellsQuery = useLocalizedSummonerSpells()
  const perkStyles = createMemo(() => {
    return localizePerkStyles(readQueryData(perkStylesQuery) ?? [], readQueryData(localizedPerkStylesQuery))
  })
  const perks = createMemo(() => {
    return localizePerks(readQueryData(perksQuery) ?? new Map<number, Perk>(), readQueryData(localizedPerksQuery))
  })
  const spells = createMemo(() => {
    return localizeSummonerSpells(readQueryData(spellsQuery) ?? [], readQueryData(localizedSpellsQuery))
  })
  // Pages from before an error, or of another lane, are no answer
  const pages = createMemo(() => {
    if (!pagesQuery.isSuccess || isLaneComing()) {
      return []
    }

    return localizeRecommendedPages(readQueryData(pagesQuery) ?? [], readQueryData(localizedPerksQuery))
  })
  // Each opening starts on the first page; resetting on close would move the mark while the sheet slides away
  const [picked, setPicked] = createSignal<string | undefined>((prev) => {
    return props.open ? undefined : prev
  })

  // The first one too when another champion's pages replace the picked one's
  const pickedPage = createMemo(() => {
    const currentPicked = picked()
    const currentPages = pages()

    return (
      currentPages.find(({ id }) => {
        return id === currentPicked
      }) ?? currentPages[0]
    )
  })

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      footer={
        <div {...attrs(styles.footer)}>
          <Show when={props.error !== undefined}>
            <p role="alert" {...attrs(text.body4, styles.errorText)}>
              {props.error}
            </p>
          </Show>

          <Button
            disabled={!pickedPage() || props.isApplying || isRefreshing()}
            style={styles.confirm}
            onClick={() => {
              const current = pickedPage()

              if (current) {
                props.onApply(current)
              }
            }}
          >
            {t('createLobby.confirm')}
          </Button>
        </div>
      }
      open={props.open}
      title={t('lobby.quickPlay.recommender')}
      onOpenChange={props.onOpenChange}
    >
      <Show when={props.mapId === null || pagesQuery.isLoading || isLaneComing()}>
        <Loader aria-label={t('common.loading')} style={styles.loader} />
      </Show>

      <Show when={pagesQuery.isError}>
        <div {...attrs(styles.error)}>
          <p role="alert" {...attrs(text.body2, styles.errorText)}>
            {t('errors.generic')}
          </p>

          <Button
            disabled={pagesQuery.isFetching}
            size="medium"
            variant="tertiary"
            onClick={() => {
              void pagesQuery.refetch()
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      </Show>

      <Show when={pagesQuery.isSuccess && !isLaneComing() && pages().length === 0}>
        <p {...attrs(text.body2, styles.empty)}>{t('lobby.quickPlay.noRecommendations')}</p>
      </Show>

      <RadioGroup
        aria-label={t('lobby.quickPlay.recommender')}
        style={styles.list}
        value={pickedPage()?.id ?? ''}
        onValueChange={setPicked}
      >
        <For each={pages()}>
          {(page) => {
            return (
              <div {...attrs(styles.page)}>
                <Radio label={page.descriptor} value={page.id} />

                <RecommendedRunePage page={page} perks={perks()} spells={spells()} styles={perkStyles()} />
              </div>
            )
          }}
        </For>
      </RadioGroup>
    </BottomSheet>
  )
}

const styles = create({
  confirm: {
    width: '100%',
  },
  empty: {
    color: color.textLabel,
    margin: 0,
    paddingBlock: 22,
  },
  error: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingBlock: 22,
  },
  errorText: {
    color: color.danger,
    margin: 0,
    textAlign: 'center',
  },
  footer: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    width: '100%',
  },
  // Figma "Body": 32 above and below; the sheet's body already pads 10
  list: {
    gap: 16,
    paddingBlock: 22,
  },
  loader: {
    alignSelf: 'center',
    marginBlock: 22,
  },
  // Figma: 16 between a page's name and its runes, and before the next page
  page: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
})

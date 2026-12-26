import { useState } from 'react'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import {
  createLcuQueryOptions,
  perksDescriptor,
  perkStylesDescriptor,
  recommendedChampionPositionsDescriptor,
  recommendedPagesDescriptor,
  summonerSpellsDescriptor,
} from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { RecommendedRunePage } from './recommended-rune-page'

import type { RuneRecommenderProps } from './picker-types'
import type { Perk } from '@/core/lcu/parsers/perks'

const SUMMONERS_RIFT = 11

// Figma "Recommender" (211:13372): the client's recommended pages for the option's champion and position, each with
// The spells it suggests. CONFIRM puts the page and its spells on the option
export function RuneRecommender({
  championId,
  error,
  isApplying,
  mapId,
  onApply,
  onOpenChange,
  open,
  position,
}: RuneRecommenderProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  // As the client does without a position: the champion's usual one on Summoner's Rift, NONE on the other maps
  const needsLane = position === '' && mapId === SUMMONERS_RIFT
  const lanesQuery = useQuery({
    ...createLcuQueryOptions(recommendedChampionPositionsDescriptor, transport),
    enabled: Boolean(transport && open && needsLane),
  })
  const lane = position || (needsLane && lanesQuery.data?.[championId]?.[0]) || 'NONE'
  const isLaneComing = needsLane && lanesQuery.isLoading
  const pagesQuery = useQuery({
    ...createLcuQueryOptions(recommendedPagesDescriptor(championId, lane, mapId ?? 0), transport),
    enabled: Boolean(transport && open && championId > 0 && mapId) && !isLaneComing,
  })
  // What it's asking again may be another answer by now
  const isRefreshing = pagesQuery.isFetching || (needsLane && lanesQuery.isFetching)
  const perkStyles = useQuery(createLcuQueryOptions(perkStylesDescriptor, transport)).data ?? []
  const perks = useQuery(createLcuQueryOptions(perksDescriptor, transport)).data ?? new Map<number, Perk>()
  const spells = useQuery(createLcuQueryOptions(summonerSpellsDescriptor, transport)).data ?? []
  // Pages from before an error, or of another lane, are no answer
  const pages = pagesQuery.isSuccess && !isLaneComing ? (pagesQuery.data ?? []) : []
  const [picked, setPicked] = useState<string>()
  const [wasOpen, setWasOpen] = useState(open)

  // Each opening starts on the first page; resetting on close would move the mark while the sheet slides away
  if (open !== wasOpen) {
    setWasOpen(open)

    if (open) {
      setPicked(undefined)
    }
  }

  // The first one too when another champion's pages replace the picked one's
  const pickedPage =
    pages.find(({ id }) => {
      return id === picked
    }) ?? pages[0]

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      footer={
        <div {...props(styles.footer)}>
          {error === undefined ? null : (
            <p role="alert" {...props(text.body4, styles.errorText)}>
              {error}
            </p>
          )}

          <Button
            disabled={!pickedPage || isApplying || isRefreshing}
            style={styles.confirm}
            onClick={() => {
              if (pickedPage) {
                onApply(pickedPage)
              }
            }}
          >
            {t('createLobby.confirm')}
          </Button>
        </div>
      }
      open={open}
      title={t('lobby.quickPlay.recommender')}
      onOpenChange={onOpenChange}
    >
      {mapId === null || pagesQuery.isLoading || isLaneComing ? (
        <Loader aria-label={t('common.loading')} style={styles.loader} />
      ) : null}

      {pagesQuery.isError ? (
        <div {...props(styles.error)}>
          <p role="alert" {...props(text.body2, styles.errorText)}>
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
      ) : null}

      {pagesQuery.isSuccess && !isLaneComing && pages.length === 0 ? (
        <p {...props(text.body2, styles.empty)}>{t('lobby.quickPlay.noRecommendations')}</p>
      ) : null}

      <RadioGroup
        aria-label={t('lobby.quickPlay.recommender')}
        style={styles.list}
        value={pickedPage?.id ?? ''}
        onValueChange={setPicked}
      >
        {pages.map((page) => {
          return (
            <div key={page.id} {...props(styles.page)}>
              <Radio label={page.descriptor} value={page.id} />

              <RecommendedRunePage page={page} perks={perks} spells={spells} styles={perkStyles} />
            </div>
          )
        })}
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

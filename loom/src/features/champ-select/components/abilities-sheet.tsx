import { useState } from 'react'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { FadeImage } from '@shoma/ui/fade-image'
import { Loader } from '@shoma/ui/loader'
import { text } from '@shoma/ui/text'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { championAbilitiesDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import { toPlainText } from './picker-utils'

import type { AbilitiesSheetProps } from './picker-types'
import type { AbilityKey } from '@/core/lcu/parsers/champion-abilities'

// Figma "Abilities" (347:30082, 347:30363) and "Champion Details" (373:41021): the champion's passive and its spells, by
// Key, and what the tapped one does. Only to read: it picks, hovers and bans nothing. In one full-height sheet, so what a
// Tap opens moves nothing over it
export function AbilitiesSheet({ championId, finalFocus, onOpenChange, open }: AbilitiesSheetProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  // Kept after closing, so the sheet that slides away keeps its content
  const [shownId, setShownId] = useState(championId)
  const [picked, setPicked] = useState<AbilityKey>('passive')
  const isOpen = open && championId > 0

  // Another champion starts from its passive
  if (championId !== shownId && championId > 0) {
    setShownId(championId)
    setPicked('passive')
  }

  const { data, isError, isFetching, refetch } = useQuery({
    ...createLcuQueryOptions(championAbilitiesDescriptor(shownId), transport),
    enabled: Boolean(transport) && isOpen,
  })
  const ability = data?.abilities.find(({ key }) => {
    return key === picked
  })

  function readKeyName(key: string) {
    return key === 'passive' ? t('champSelect.abilities.passive') : key.toUpperCase()
  }

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.close')}
      finalFocus={finalFocus}
      open={isOpen}
      title={t('champSelect.abilities.title')}
      onOpenChange={onOpenChange}
    >
      {data ? (
        <div {...props(styles.root)}>
          <div {...props(styles.champion)}>
            <FadeImage src={communityDragonGameDataUrl(data.portraitPath)} style={styles.portrait} />

            <div {...props(styles.names)}>
              <p {...props(text.heading3, styles.name)}>{data.name}</p>

              <p {...props(text.body3, styles.title)}>{data.title}</p>
            </div>
          </div>

          <TileGroup
            aria-label={t('champSelect.abilities.title')}
            style={styles.tiles}
            value={[picked]}
            onValueChange={(values) => {
              const next = data.abilities.find(({ key }) => {
                return key === values[0]
              })

              // Tapping the shown one again keeps it
              if (next) {
                setPicked(next.key)
              }
            }}
          >
            {data.abilities.map(({ iconPath, key, name }) => {
              return (
                <div key={key} {...props(styles.ability)}>
                  <Tile
                    labelHidden
                    image={communityDragonGameDataUrl(iconPath)}
                    label={`${readKeyName(key)}: ${name}`}
                    style={styles.tile}
                    value={key}
                  />

                  <span aria-hidden {...props(text.marcellus13, styles.key)}>
                    {readKeyName(key)}
                  </span>
                </div>
              )
            })}
          </TileGroup>

          <div aria-live="polite" {...props(styles.detail)}>
            {ability ? (
              <>
                <h3 {...props(text.heading3, styles.name)}>{ability.name}</h3>

                <p {...props(text.marcellus16, styles.name)}>{readKeyName(ability.key)}</p>

                <p {...props(text.body2, styles.description)}>{toPlainText(ability.description)}</p>

                {ability.variants.map((variant) => {
                  return (
                    <div key={variant.key} {...props(styles.variant)}>
                      <h4 {...props(text.marcellus16, styles.name)}>{`${readKeyName(variant.key)}: ${variant.name}`}</h4>

                      <p {...props(text.body2, styles.description)}>{toPlainText(variant.description)}</p>
                    </div>
                  )
                })}
              </>
            ) : null}
          </div>
        </div>
      ) : (
        <div {...props(styles.pending)}>
          {isError && !isFetching ? (
            <>
              <p role="alert" {...props(text.body2, styles.description)}>
                {t('champSelect.abilities.error')}
              </p>

              <Button
                variant="secondary"
                onClick={() => {
                  void refetch()
                }}
              >
                {t('common.retry')}
              </Button>
            </>
          ) : (
            <Loader aria-label={t('common.loading')} />
          )}
        </div>
      )}
    </BottomSheet>
  )
}

const styles = create({
  ability: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    minWidth: 0,
  },
  champion: {
    alignItems: 'center',
    display: 'flex',
    gap: 16,
  },
  description: {
    color: color.text,
    margin: 0,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-line',
  },
  detail: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  key: {
    color: color.textLabel,
  },
  name: {
    color: color.text,
    margin: 0,
  },
  names: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    minWidth: 0,
  },
  pending: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    gap: 16,
    justifyContent: 'center',
  },
  portrait: {
    flexShrink: 0,
    height: 73,
    width: 73,
  },
  // Room for the shown tile's ring
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: 24,
    paddingBlock: 6,
  },
  tile: {
    aspectRatio: '1',
    height: 'auto',
    width: '100%',
  },
  tiles: {
    display: 'grid',
    gap: 16,
    gridTemplateColumns: 'repeat(5, minmax(0, 72px))',
  },
  title: {
    color: color.textSecondary,
    margin: 0,
  },
  variant: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
})

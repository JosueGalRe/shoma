import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { FadeImage } from '@shoma/ui/fade-image'
import { Loader } from '@shoma/ui/loader'
import { text } from '@shoma/ui/text'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useLocalizedChampionAbilities } from '@/core/http/cdragon'
import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { championAbilitiesDescriptor, createLcuQueryOptions } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useTranslation } from '@/i18n'

import { readQueryData } from '../query-utils'

import { toPlainText } from './picker-utils'

import type { AbilitiesSheetProps } from './picker-types'
import type { AbilityKey } from '@/core/lcu/parsers/champion-abilities'

// Figma "Abilities" (347:30082, 347:30363) and "Champion Details" (373:41021): the champion's passive and its spells, by
// Key, and what the tapped one does. Only to read: it picks, hovers and bans nothing. In one full-height sheet, so what a
// Tap opens moves nothing over it
export function AbilitiesSheet(props: AbilitiesSheetProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  // Kept after closing, so the sheet that slides away keeps its content
  const shownId = createMemo<number>((prev) => {
    return props.championId > 0 ? props.championId : (prev ?? props.championId)
  })
  // Another champion starts from its passive
  const [picked, setPicked] = createSignal<AbilityKey>(() => {
    shownId()

    return 'passive' as const
  })
  const isOpen = createMemo(() => {
    return props.open && props.championId > 0
  })

  const localizedAbilitiesQuery = useLocalizedChampionAbilities(shownId, isOpen)
  const abilitiesQuery = useQuery(() => {
    const currentTransport = transport()

    return {
      ...createLcuQueryOptions(championAbilitiesDescriptor(shownId()), currentTransport),
      enabled: Boolean(currentTransport) && isOpen(),
    }
  })
  const data = createMemo(() => {
    return readQueryData(localizedAbilitiesQuery) ?? readQueryData(abilitiesQuery)
  })
  const ability = createMemo(() => {
    return data()?.abilities.find(({ key }) => {
      return key === picked()
    })
  })

  function readKeyName(key: string) {
    return key === 'passive' ? t('champSelect.abilities.passive') : key.toUpperCase()
  }

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.close')}
      finalFocus={props.finalFocus}
      open={isOpen()}
      title={t('champSelect.abilities.title')}
      onOpenChange={props.onOpenChange}
    >
      <Show
        when={data()}
        fallback={
          <div {...attrs(styles.pending)}>
            <Show
              when={abilitiesQuery.isError && !abilitiesQuery.isFetching}
              fallback={<Loader aria-label={t('common.loading')} />}
            >
              <p role="alert" {...attrs(text.body2, styles.description)}>
                {t('champSelect.abilities.error')}
              </p>

              <Button
                variant="secondary"
                onClick={() => {
                  void abilitiesQuery.refetch()
                }}
              >
                {t('common.retry')}
              </Button>
            </Show>
          </div>
        }
      >
        {(abilitiesData) => {
          return (
            <div {...attrs(styles.root)}>
              <div {...attrs(styles.champion)}>
                <FadeImage src={communityDragonGameDataUrl(abilitiesData().portraitPath)} style={styles.portrait} />

                <div {...attrs(styles.names)}>
                  <p {...attrs(text.heading3, styles.name)}>{abilitiesData().name}</p>

                  <p {...attrs(text.body3, styles.title)}>{abilitiesData().title}</p>
                </div>
              </div>

              <TileGroup
                aria-label={t('champSelect.abilities.title')}
                style={styles.tiles}
                value={[picked()]}
                onValueChange={(values) => {
                  const next = abilitiesData().abilities.find(({ key }) => {
                    return key === values[0]
                  })

                  // Tapping the shown one again keeps it
                  if (next) {
                    setPicked(next.key)
                  }
                }}
              >
                <For each={abilitiesData().abilities}>
                  {(item) => {
                    return (
                      <div {...attrs(styles.ability)}>
                        <Tile
                          labelHidden
                          image={communityDragonGameDataUrl(item.iconPath)}
                          label={`${readKeyName(item.key)}: ${item.name}`}
                          style={styles.tile}
                          value={item.key}
                        />

                        <span aria-hidden="true" {...attrs(text.marcellus13, styles.key)}>
                          {readKeyName(item.key)}
                        </span>
                      </div>
                    )
                  }}
                </For>
              </TileGroup>

              <div aria-live="polite" {...attrs(styles.detail)}>
                <Show when={ability()}>
                  {(currentAbility) => {
                    return (
                      <>
                        <h3 {...attrs(text.heading3, styles.name)}>{currentAbility().name}</h3>

                        <p {...attrs(text.marcellus16, styles.name)}>{readKeyName(currentAbility().key)}</p>

                        <p {...attrs(text.body2, styles.description)}>{toPlainText(currentAbility().description)}</p>

                        <For each={currentAbility().variants}>
                          {(variant) => {
                            return (
                              <div {...attrs(styles.variant)}>
                                <h4 {...attrs(text.marcellus16, styles.name)}>
                                  {`${readKeyName(variant.key)}: ${variant.name}`}
                                </h4>

                                <p {...attrs(text.body2, styles.description)}>{toPlainText(variant.description)}</p>
                              </div>
                            )
                          }}
                        </For>
                      </>
                    )
                  }}
                </Show>
              </div>
            </div>
          )
        }}
      </Show>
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

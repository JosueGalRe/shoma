import { For } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { ScrollArea } from '@shoma/ui/scroll-area'
import { text } from '@shoma/ui/text'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { createLcuQueryOptions, currentSummonerDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { SpellId } from '@/core/types/branded'
import { InfoSheet } from '@/features/champ-select/components/info-sheet'
import { useReturnFocus } from '@/features/champ-select/hooks/use-return-focus'
import { readQueryData } from '@/features/champ-select/query-utils'
import { useTranslation } from '@/i18n'
import { resolveSpellIcon } from '@/lib/asset-resolver'

import { ChampSelectAction } from './champ-select-action'
import { toggleSpell } from './champ-select-screen-utils'

import type { ChampSelectPanelProps } from './champ-select-screen-types'
import type { SummonerSpell } from '@/core/lcu/queries/summoner'

// Figma "Spells Selection": the mode's summoner spells, two picked, D then F. Spells above the player's level are locked,
// As the client locks them. CONFIRM takes both into the game
export function SpellsPanel(props: ChampSelectPanelProps & { isChecking: boolean }) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const toast = useToast()
  const summonerQuery = useQuery(() => {
    return createLcuQueryOptions(currentSummonerDescriptor, transport())
  })
  const [draft, setDraft] = createSignal<[number, number] | undefined>(undefined)
  const [isSending, setIsSending] = createSignal(false)
  // Kept after closing, so the sheet keeps its text while it slides away
  const [info, setInfo] = createSignal<SummonerSpell | undefined>(undefined)
  const [isInfoOpen, setIsInfoOpen] = createSignal(false)
  const { finalFocus, keepOpener } = useReturnFocus()

  const level = () => {
    return readQueryData(summonerQuery)?.summonerLevel
  }

  function isLocked(spell: SummonerSpell) {
    const currentLevel = level()

    return typeof currentLevel === 'number' && (spell.summonerLevel ?? 0) > currentLevel
  }

  const spells = createMemo(() => {
    const gameMode = props.champSelect.gameMode ?? 'CLASSIC'

    return props.champSelect.summonerSpells.filter((spell) => {
      return spell.gameModes?.includes(gameMode)
    })
  })
  const saved = createMemo<[number, number]>(() => {
    return [props.champSelect.selection.spell1Id ?? 0, props.champSelect.selection.spell2Id ?? 0]
  })
  // The mode may come after some were picked, and leave them out
  const picked = createMemo<[number, number]>(() => {
    const currentSpells = spells()
    const [first = 0, second = 0] = (draft() ?? saved()).map((id) => {
      return currentSpells.some((spell) => {
        return spell.id === id && !isLocked(spell)
      })
        ? id
        : 0
    })

    return [first, second]
  })
  const pickedValues = createMemo(() => {
    return picked().flatMap((id) => {
      return id > 0 ? [String(id)] : []
    })
  })

  const infoBody = () => {
    const currentInfo = info()

    return [
      currentInfo?.description,
      currentInfo && isLocked(currentInfo)
        ? t('lobby.quickPlay.unlocksAtLevel', { level: currentInfo.summonerLevel })
        : undefined,
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  return (
    <div {...attrs(styles.root)}>
      <h2 {...attrs(text.heading2, styles.subtitle)}>{t('champSelect.selectSpells')}</h2>

      <ScrollArea contentStyle={styles.content} style={styles.scroll}>
        <TileGroup
          multiple
          aria-label={t('champSelect.spells')}
          style={styles.grid}
          value={pickedValues()}
          onValueChange={(values) => {
            const currentValues = pickedValues()
            const toggled =
              values.find((value) => {
                return !currentValues.includes(value)
              }) ??
              currentValues.find((value) => {
                return !values.includes(value)
              })

            if (toggled) {
              setDraft(toggleSpell(picked(), Number(toggled)))
            }
          }}
        >
          <For each={spells()}>
            {(spell) => {
              return (
                <Tile
                  disabled={isLocked(spell)}
                  image={resolveSpellIcon(spell.id, spells())}
                  infoLabel={t('lobby.quickPlay.aboutSpell', { name: spell.name })}
                  label={spell.name}
                  style={styles.tile}
                  value={String(spell.id)}
                  onInfoClick={(event) => {
                    if (event.currentTarget instanceof HTMLElement) {
                      keepOpener(event.currentTarget)
                    }

                    setInfo(spell)
                    setIsInfoOpen(true)
                  }}
                />
              )
            }}
          </For>
        </TileGroup>
      </ScrollArea>

      <p {...attrs(text.body1, styles.count)}>{t('champSelect.spellsPicked', { count: pickedValues().length })}</p>

      <InfoSheet
        body={infoBody()}
        finalFocus={finalFocus}
        open={isInfoOpen()}
        title={info()?.name ?? ''}
        onOpenChange={setIsInfoOpen}
      />

      <ChampSelectAction
        disabled={
          props.isChecking ||
          !props.champSelect.isModeClear ||
          isSending() ||
          picked().includes(0) ||
          (picked()[0] === saved()[0] && picked()[1] === saved()[1])
        }
        label={t('createLobby.confirm')}
        slot={props.actionSlot}
        onClick={(button) => {
          const [first, second] = picked()

          setIsSending(true)

          void props.champSelect.changeSelection({ spell1Id: SpellId(first), spell2Id: SpellId(second) }).then((ok) => {
            setIsSending(false)

            if (ok) {
              setDraft(undefined)

              return
            }

            if (button.isConnected) {
              toast.add({ title: t('errors.generic'), type: 'error' })
            }
          })
        }}
      />
    </div>
  )
}

const styles = create({
  // Room for the picked tiles' ring and the info badges, which reach past them
  content: {
    padding: 16,
  },
  count: {
    color: color.text,
    flexShrink: 0,
    margin: 0,
  },
  // Figma: 80px tiles four to a row across the body, 16 between rows. Narrower on a phone under the Figma's 412px, to
  // Keep each badge (10px past its tile) off the next one's ring (5px)
  grid: {
    columnGap: { '@media (max-width: 411px)': 16, default: 12 },
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 80px))',
    justifyContent: 'space-between',
    rowGap: 16,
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
  scroll: {
    flexShrink: 1,
    margin: -16,
    minHeight: 0,
  },
  subtitle: {
    color: color.text,
    flexShrink: 0,
    margin: 0,
  },
  tile: {
    aspectRatio: '1',
    height: 'auto',
    width: '100%',
  },
})

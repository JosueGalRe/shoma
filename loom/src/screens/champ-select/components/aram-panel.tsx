import { For, Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { Icon } from '@shoma/ui/icon'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { Tab, Tabs, TabsList, TabsPanel } from '@shoma/ui/tabs'
import { Tile, TileGroup } from '@shoma/ui/tile'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { ChampionId } from '@/core/types/branded'
import { useTranslation } from '@/i18n'
import { resolveChampionLoading } from '@/lib/asset-resolver'

import { SkinPanel } from './skin-panel'

import type { AramPanelProps } from './champ-select-screen-types'
import type { ChampionSummary } from '@/core/http/ddragon'

type AramTab = 'champion' | 'cosmetics'

function readChampionName(champions: readonly ChampionSummary[], championId: number): string {
  return (
    champions.find(({ id }) => {
      return id === championId
    })?.name ?? ''
  )
}

// Shortcut: two empty cards until the deal arrives, as Figma's frame draws them; three with the blessing would grow it
const PLACEHOLDER_CARDS = [0, 1]

// Figma ARAM "Champion Selection" (336:17012): the player's cards, then the team's bench under them. A tap on a card picks
// It at once, as the client's does: ARAM has no CONFIRM. Once picked, the other cards go grey and a tap on one swaps to
// It, as the client lets until the picks end; the bench opens in finalization. Cosmetics waits for the champion. Figma's
// Search isn't drawn: there's nothing to search
export function AramPanel(props: AramPanelProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const [tab, setTab] = createSignal<AramTab>('champion')
  // The card on its way, shown picked until the session says so
  const [picking, setPicking] = createSignal<number | undefined>(undefined)
  const [isSending, setIsSending] = createSignal(false)

  const local = createMemo(() => {
    return props.champSelect.team.find((member) => {
      return member.cellId === props.champSelect.localPlayerCellId
    })
  })
  const championId = createMemo(() => {
    return local()?.championId ?? 0
  })
  const hasPicked = createMemo(() => {
    return championId() > 0
  })
  const isPicking = createMemo(() => {
    return props.champSelect.session?.timer?.phase === 'BAN_PICK'
  })
  // The player's own cards stay in their row
  const bench = createMemo(() => {
    const cards = new Set<number>(props.champSelect.aram.cards)

    return props.champSelect.aram.bench.filter((benchId) => {
      return !cards.has(benchId)
    })
  })
  const cardValue = createMemo(() => {
    return hasPicked() ? championId() : (picking() ?? 0)
  })

  async function send(pending: Promise<boolean>) {
    setIsSending(true)

    const ok = await pending

    setIsSending(false)

    if (!ok) {
      toast.add({ title: t('errors.generic'), type: 'error' })
    }

    return ok
  }

  function pick(cardId: number) {
    setPicking(cardId)

    void send(props.champSelect.aram.pickCard(ChampionId(cardId))).then((ok) => {
      if (!ok) {
        setPicking(undefined)
      }
    })
  }

  function swapTo(benchId: number) {
    if (benchId !== championId() && props.champSelect.aram.bench.includes(ChampionId(benchId))) {
      void send(props.champSelect.aram.swapBench(ChampionId(benchId)))
    }
  }

  return (
    <Tabs
      style={styles.root}
      value={hasPicked() ? tab() : 'champion'}
      onValueChange={(value) => {
        if (value === 'champion' || value === 'cosmetics') {
          setTab(value)
        }
      }}
    >
      <TabsList style={styles.list}>
        <Tab value="champion">{t('champSelect.champion')}</Tab>

        <Tab disabled={!hasPicked()} value="cosmetics">
          {t('champSelect.cosmetics')}
        </Tab>
      </TabsList>

      <TabsPanel style={styles.panel} value="champion">
        <ScrollArea contentStyle={styles.content} style={styles.scroll}>
          <Show
            when={props.champSelect.aram.cards.length === 0}
            fallback={
              <TileGroup
                aria-label={t('champSelect.cards')}
                style={styles.cards}
                value={cardValue() > 0 ? [String(cardValue())] : []}
                onValueChange={(values) => {
                  const picked = Number(values[0])

                  if (picked <= 0) {
                    return
                  }

                  if (hasPicked()) {
                    swapTo(picked)

                    return
                  }

                  pick(picked)
                }}
              >
                <For each={props.champSelect.aram.cards}>
                  {(cardId) => {
                    return (
                      <Tile
                        disabled={isSending()}
                        image={resolveChampionLoading(cardId, props.champSelect.champions) ?? ''}
                        label={readChampionName(props.champSelect.champions, cardId)}
                        style={[styles.card, hasPicked() && cardId !== championId() && styles.unpicked]}
                        value={String(cardId)}
                      />
                    )
                  }}
                </For>
              </TileGroup>
            }
          >
            <div {...attrs(styles.cards)}>
              <For each={PLACEHOLDER_CARDS}>
                {() => {
                  return (
                    <span aria-hidden="true" {...attrs(styles.card, styles.placeholder)}>
                      <Icon name="champion" />
                    </span>
                  )
                }}
              </For>
            </div>
          </Show>

          <Show when={bench().length > 0}>
            <TileGroup
              aria-label={t('champSelect.bench')}
              style={styles.bench}
              value={[]}
              onValueChange={(values) => {
                swapTo(Number(values[0]))
              }}
            >
              <For each={bench()}>
                {(benchId) => {
                  return (
                    <Tile
                      disabled={!hasPicked() || isPicking() || isSending()}
                      image={communityDragonGameDataUrl(`/lol-game-data/assets/v1/champion-icons/${benchId}.png`)}
                      label={readChampionName(props.champSelect.champions, benchId)}
                      style={styles.benchTile}
                      value={String(benchId)}
                    />
                  )
                }}
              </For>
            </TileGroup>
          </Show>
        </ScrollArea>
      </TabsPanel>

      <TabsPanel style={styles.panel} value="cosmetics">
        <SkinPanel champSelect={props.champSelect} />
      </TabsPanel>
    </Tabs>
  )
}

const styles = create({
  // Figma "More champions": 56px tiles, five to a row, 16 apart; narrower on a small phone
  bench: {
    display: 'grid',
    gap: 16,
    gridTemplateColumns: 'repeat(5, minmax(0, 56px))',
    justifyContent: 'center',
  },
  benchTile: {
    aspectRatio: '1',
    height: 'auto',
    width: '100%',
  },
  // Figma: the cards' 101x181 "Champions", 16 apart and centered; three are narrower on a small phone
  card: {
    height: 181,
    width: '100%',
  },
  cards: {
    display: 'grid',
    gap: 16,
    gridAutoColumns: 'minmax(0, 101px)',
    gridAutoFlow: 'column',
    justifyContent: 'center',
  },
  // Figma "Body": 24 at the sides, 32 between the cards and the bench; room for the picked card's ring
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 32,
    paddingBlock: 6,
    paddingInline: 24,
  },
  list: {
    alignSelf: 'center',
  },
  panel: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
  },
  // The card frame before the deal: the tile's edge and the champion mark
  placeholder: {
    alignItems: 'center',
    borderColor: color.tileBorder,
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    color: color.text,
    display: 'flex',
    justifyContent: 'center',
  },
  // Figma "Body": the tabs 16 under the timer and 32 over the cards
  root: {
    flexGrow: 1,
    gap: 26,
    minHeight: 0,
    paddingBlockStart: 16,
  },
  scroll: {
    flexGrow: 1,
  },
  // Figma: the cards not picked lose their color
  unpicked: {
    filter: 'grayscale(1)',
  },
})

import { Show } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { EmptySlot } from '@shoma/ui/empty-slot'
import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { EMOTE_WHEEL_SLOTS, EMPTY_EMOTE_ID } from '@/core/lcu/parsers/cosmetics'
import { findSkinOf } from '@/core/lcu/parsers/skins'
import {
  championSkinsDescriptor,
  createLcuQueryOptions,
  emoteCatalogDescriptor,
  perksCurrentPageDescriptor,
  perksDescriptor,
  writablePerksPagesDescriptor,
} from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { BRAVERY_CHAMPION_ID, BRAVERY_CIRCLE_URL } from '@/features/champ-select/arena'
import { AbilitiesSheet } from '@/features/champ-select/components/abilities-sheet'
import { useOpenIn } from '@/features/champ-select/hooks/use-champ-select-context'
import { useReturnFocus } from '@/features/champ-select/hooks/use-return-focus'
import { readQueryData } from '@/features/champ-select/query-utils'
import { useTranslation } from '@/i18n'
import { resolveSpellIcon } from '@/lib/asset-resolver'

import { ChampSelectAction } from './champ-select-action'
import { PicksDecoration } from './picks-decoration'

import type { ChampSelectTab, PicksPanelProps } from './champ-select-screen-types'
import type { IconName } from '@shoma/ui/icon'
import type { StyleXStyles } from '@stylexjs/stylex'

interface PickSlotProps {
  icon: IconName
  // Undefined with nothing picked, '' for what has no art to show
  image: string | undefined
  isPickingCards: boolean
  isStarting: boolean
  label: string
  onOpenTab: (tab: ChampSelectTab) => void
  style: StyleXStyles
  tab: ChampSelectTab
}

// The Figma's sizes from 821px of height inside the safe area, down to 566: all together they give up each pixel the screen
// Loses, so all of them show at once with what's above and below (318px). Under that, they scroll
const SPARE = '(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 566px)'
const CHAMPION_SIZE = `clamp(72px, 72px + ${SPARE} * 0.396, 173px)`
const EDGE = `clamp(8px, 8px + ${SPARE} * 0.0314, 16px)`
const GAP = `clamp(8px, 8px + ${SPARE} * 0.0863, 30px)`
const SQUARE_SIZE = `clamp(44px, 44px + ${SPARE} * 0.1412, 80px)`

function tile(path: string | undefined) {
  return path ? communityDragonGameDataUrl(path) : undefined
}

function PickSlot(props: PickSlotProps) {
  function open() {
    props.onOpenTab(props.tab)
  }

  return (
    <Show when={!props.isPickingCards || props.tab === 'champion'}>
      <Show
        when={props.image !== undefined}
        fallback={
          <EmptySlot
            aria-label={props.label}
            disabled={props.isStarting}
            icon={<Icon name={props.icon} />}
            style={props.style}
            onClick={open}
          />
        }
      >
        <button
          aria-label={props.label}
          disabled={props.isStarting}
          type="button"
          {...attrs(styles.filled, props.style)}
          onClick={open}
        >
          <Show when={props.image && props.image !== '' ? props.image : undefined} fallback={<Icon name={props.icon} />}>
            {(src) => {
              return (
                <FadeImage
                  fallback={props.tab === 'emote' ? <Icon name={props.icon} /> : undefined}
                  src={src()}
                  style={styles.image}
                />
              )
            }}
          </Show>
        </button>
      </Show>
    </Show>
  )
}

// Figma "Picks": what the player takes into the game, in the frame the Figma draws: the champion, its skin, the two
// Spells, the rune page's keystone and the ward, or ARAM's companion and the emotes. Each one opens its tab
export function PicksPanel(props: PicksPanelProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const pagesQuery = useQuery(() => {
    return createLcuQueryOptions(writablePerksPagesDescriptor, transport())
  })
  const currentPageQuery = useQuery(() => {
    return createLcuQueryOptions(perksCurrentPageDescriptor, transport())
  })
  const perksQuery = useQuery(() => {
    return createLcuQueryOptions(perksDescriptor, transport())
  })
  // The whole catalog is too much for one image: only if the emotes' section already asked for it
  const emoteCatalogQuery = useQuery(() => {
    return {
      ...createLcuQueryOptions(emoteCatalogDescriptor, transport()),
      enabled: false,
    }
  })
  // The champion the sheet was opened for, whatever is traded after
  const [consultedId, setConsultedId] = createSignal(0)
  const [isAbilitiesOpen, setIsAbilitiesOpen] = useOpenIn(() => {
    return props.contextId
  })
  const { finalFocus, keepOpener } = useReturnFocus()

  const local = createMemo(() => {
    return props.champSelect.team.find((member) => {
      return member.cellId === props.champSelect.localPlayerCellId
    })
  })
  const summonerId = createMemo(() => {
    return local()?.summonerId ?? 0
  })
  const championId = createMemo(() => {
    const member = local()

    return member?.championId || member?.championPickIntent || 0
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
    return readQueryData(skinsQuery)
  })
  const baseSkin = createMemo(() => {
    return skins()?.find(({ isBase }) => {
      return isBase
    })
  })
  // Arena's Valentía has no skins: the client's round art
  const championArt = createMemo(() => {
    return championId() === BRAVERY_CHAMPION_ID ? BRAVERY_CIRCLE_URL : tile(baseSkin()?.tilePath)
  })
  const skin = createMemo(() => {
    return findSkinOf(skins() ?? [], props.champSelect.selection.skinId || championId() * 1000)
  })
  const keystone = createMemo(() => {
    const pages = readQueryData(pagesQuery) ?? []
    const currentPage = readQueryData(currentPageQuery)
    const perks = readQueryData(perksQuery)
    const page = pages.find((each) => {
      return each.id === currentPage?.id
    })

    return page ? perks?.get(page.selectedPerkIds[0] ?? 0) : undefined
  })
  const ward = createMemo(() => {
    return props.champSelect.wardSkins.find((each) => {
      return each.id === props.champSelect.selection.wardSkinId
    })
  })

  // NEXT opens the first section still missing its pick, in the tabs' order
  const next = createMemo<ChampSelectTab | undefined>(() => {
    const { selection } = props.champSelect
    const missing: { isMissing: boolean; tab: ChampSelectTab }[] = [
      { isMissing: championId() === 0, tab: 'champion' },
      { isMissing: !selection.spell1Id || !selection.spell2Id, tab: 'spell' },
      { isMissing: !props.champSelect.runeTarget.suppressesRunes && !keystone(), tab: 'rune' },
      { isMissing: props.hasWards && !ward(), tab: 'ward' },
    ]

    return missing.find(({ isMissing, tab }) => {
      return isMissing && !props.isStarting && (!props.isPickingCards || tab === 'champion')
    })?.tab
  })

  const emoteId = createMemo(() => {
    return EMOTE_WHEEL_SLOTS.map((slot) => {
      return props.emotes.saved?.[slot] ?? EMPTY_EMOTE_ID
    }).find((id) => {
      return id !== EMPTY_EMOTE_ID
    })
  })
  const emoteArt = createMemo(() => {
    const currentEmoteId = emoteId()

    return readQueryData(emoteCatalogQuery)?.find(({ itemId }) => {
      return itemId === currentEmoteId
    })?.imagePath
  })
  const companion = () => {
    return props.companions.inventory?.selectedLoadoutItem
  }
  // Emotes and companions aren't needed to play, so NEXT doesn't ask for them
  const hasAbilities = () => {
    return props.champSelect.isArena || props.champSelect.isAram
  }

  function spell(id: number | null) {
    return id ? resolveSpellIcon(id, props.champSelect.summonerSpells) : undefined
  }

  return (
    <ScrollArea contentStyle={styles.content} style={styles.scroll}>
      <div {...attrs(styles.stage)}>
        <Show when={!props.isPickingCards}>
          <PicksDecoration />
        </Show>

        <Show
          when={championArt()}
          fallback={
            <EmptySlot
              aria-label={t('champSelect.champion')}
              disabled={props.isStarting}
              icon={<Icon name="champion" />}
              style={styles.champion}
              variant="friend"
              onClick={() => {
                props.onOpenTab('champion')
              }}
            />
          }
        >
          {(art) => {
            return (
              <button
                aria-label={t('champSelect.champion')}
                disabled={props.isStarting}
                type="button"
                {...attrs(styles.filled, styles.champion)}
                onClick={() => {
                  props.onOpenTab('champion')
                }}
              >
                <FadeImage src={art()} style={styles.image} />
              </button>
            )
          }}
        </Show>

        {/* Valentía's champion, and so its skin, is revealed at the loading screen */}
        <Show when={championId() !== BRAVERY_CHAMPION_ID}>
          <PickSlot
            icon="champion"
            image={tile(skin()?.tilePath)}
            isPickingCards={props.isPickingCards}
            isStarting={props.isStarting}
            label={t('champSelect.cosmetics')}
            style={styles.square}
            tab="champion"
            onOpenTab={props.onOpenTab}
          />
        </Show>

        <div {...attrs(styles.row, styles.spells, props.isPickingCards && styles.hidden)}>
          <PickSlot
            icon="spell"
            image={spell(props.champSelect.selection.spell1Id)}
            isPickingCards={props.isPickingCards}
            isStarting={props.isStarting}
            label={t('champSelect.spell1')}
            style={styles.spell}
            tab="spell"
            onOpenTab={props.onOpenTab}
          />

          <PickSlot
            icon="spell"
            image={spell(props.champSelect.selection.spell2Id)}
            isPickingCards={props.isPickingCards}
            isStarting={props.isStarting}
            label={t('champSelect.spell2')}
            style={styles.spell}
            tab="spell"
            onOpenTab={props.onOpenTab}
          />
        </div>

        <div {...attrs(styles.row, props.isPickingCards && styles.hidden)}>
          <Show when={!props.champSelect.runeTarget.suppressesRunes}>
            <PickSlot
              icon="rune"
              image={keystone() ? communityDragonGameDataUrl(keystone()?.iconPath ?? '') : undefined}
              isPickingCards={props.isPickingCards}
              isStarting={props.isStarting}
              label={t('champSelect.rune')}
              style={styles.square}
              tab="rune"
              onOpenTab={props.onOpenTab}
            />
          </Show>

          <Show when={props.hasWards}>
            <PickSlot
              icon="sentinel"
              image={ward()?.wardImagePath ? communityDragonGameDataUrl(ward()?.wardImagePath ?? '') : undefined}
              isPickingCards={props.isPickingCards}
              isStarting={props.isStarting}
              label={t('champSelect.wardSkin')}
              style={styles.square}
              tab="ward"
              onOpenTab={props.onOpenTab}
            />
          </Show>

          <Show when={props.companions.isEnabled}>
            <PickSlot
              icon="tacticians"
              image={companion()?.itemId ? (tile(companion()?.loadoutsIcon) ?? '') : undefined}
              isPickingCards={props.isPickingCards}
              isStarting={props.isStarting}
              label={
                companion()?.itemId
                  ? t('champSelect.companions.picked', { name: companion()?.name ?? '' })
                  : t('champSelect.companions.title')
              }
              style={styles.square}
              tab="companion"
              onOpenTab={props.onOpenTab}
            />
          </Show>

          <Show when={props.emotes.isEnabled}>
            <PickSlot
              icon="emote"
              image={emoteId() === undefined ? undefined : (tile(emoteArt()) ?? '')}
              isPickingCards={props.isPickingCards}
              isStarting={props.isStarting}
              label={t('champSelect.emotes.title')}
              style={styles.square}
              tab="emote"
              onOpenTab={props.onOpenTab}
            />
          </Show>
        </div>
      </div>

      <ChampSelectAction
        disabled={!next()}
        label={t('createLobby.next')}
        secondary={
          hasAbilities()
            ? {
                // Valentía's champion isn't known yet
                disabled: championId() <= 0,
                label: t('champSelect.abilities.title'),
                onClick: (button) => {
                  keepOpener(button)
                  setConsultedId(championId())
                  setIsAbilitiesOpen(true)
                },
              }
            : undefined
        }
        slot={props.actionSlot}
        onClick={() => {
          const target = next()

          if (target) {
            props.onOpenTab(target)
          }
        }}
      />

      <AbilitiesSheet
        championId={consultedId()}
        finalFocus={finalFocus}
        open={isAbilitiesOpen()}
        onOpenChange={setIsAbilitiesOpen}
      />
    </ScrollArea>
  )
}

const styles = create({
  // Figma: the 173px circle with a 2px shimmer-500 edge over a soft glow
  champion: {
    backgroundImage: `radial-gradient(rgb(255 255 255 / 10%), ${color.background} 71%)`,
    borderRadius: '50%',
    borderWidth: 2,
    height: CHAMPION_SIZE,
    overflow: 'hidden',
    position: 'relative',
    width: CHAMPION_SIZE,
  },
  content: {
    display: 'flex',
    justifyContent: 'center',
    paddingBlockEnd: EDGE,
    paddingBlockStart: EDGE,
  },
  filled: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    backgroundColor: color.background,
    borderColor: color.accent,
    borderStyle: 'solid',
    borderWidth: 2,
    boxSizing: 'border-box',
    color: color.icon,
    cursor: { ':disabled': 'default', default: 'pointer' },
    display: 'flex',
    justifyContent: 'center',
    opacity: { ':disabled': 0.4, default: 1 },
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 0,
    position: 'relative',
    touchAction: 'manipulation',
  },
  hidden: {
    display: 'none',
  },
  image: {
    display: 'block',
    height: '100%',
    objectFit: 'cover',
    width: '100%',
  },
  row: {
    display: 'flex',
    gap: 8,
    position: 'relative',
  },
  scroll: {
    flexGrow: 1,
  },
  spell: {
    height: 40,
    width: 40,
  },
  spells: {
    gap: 4,
  },
  square: {
    height: SQUARE_SIZE,
    width: SQUARE_SIZE,
  },
  // Figma "Hub": a column 30 apart over the decoration, as wide as it
  stage: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: GAP,
    position: 'relative',
    width: 345,
  },
})

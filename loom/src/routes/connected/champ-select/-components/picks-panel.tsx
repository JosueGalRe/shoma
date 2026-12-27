import { useState } from 'react'

import { EmptySlot } from '@shoma/ui/empty-slot'
import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { ScrollArea } from '@shoma/ui/scroll-area'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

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
import { resolveSpellIcon } from '@/lib/asset-resolver'

import { ChampSelectAction } from './champ-select-action'
import { PicksDecoration } from './picks-decoration'

import type { ChampSelectTab, PicksPanelProps } from './champ-select-screen-types'
import type { IconName } from '@shoma/ui/icon'
import type { StyleXStyles } from '@stylexjs/stylex'

interface Pick {
  icon: IconName
  // Undefined with nothing picked, '' for what has no art to show
  image: string | undefined
  label: string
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

// Figma "Picks": what the player takes into the game, in the frame the Figma draws: the champion, its skin, the two
// Spells, the rune page's keystone and the ward, or ARAM's companion and the emotes. Each one opens its tab
export function PicksPanel({
  actionSlot,
  champSelect,
  companions,
  contextId,
  emotes,
  hasWards,
  isPickingCards,
  isStarting,
  onOpenTab,
}: PicksPanelProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const pages = useQuery(createLcuQueryOptions(writablePerksPagesDescriptor, transport)).data ?? []
  const currentPage = useQuery(createLcuQueryOptions(perksCurrentPageDescriptor, transport)).data
  const perks = useQuery(createLcuQueryOptions(perksDescriptor, transport)).data
  // The whole catalog is too much for one image: only if the emotes' section already asked for it
  const emoteCatalog = useQuery({
    ...createLcuQueryOptions(emoteCatalogDescriptor, transport),
    enabled: false,
  }).data
  // The champion the sheet was opened for, whatever is traded after
  const [consultedId, setConsultedId] = useState(0)
  const [isAbilitiesOpen, setIsAbilitiesOpen] = useOpenIn(contextId)
  const { finalFocus, keepOpener } = useReturnFocus()
  const { selection } = champSelect
  const local = champSelect.team.find((member) => {
    return member.cellId === champSelect.localPlayerCellId
  })
  const summonerId = local?.summonerId ?? 0
  const championId = local?.championId || local?.championPickIntent || 0
  const skins = useQuery({
    ...createLcuQueryOptions(championSkinsDescriptor(summonerId, championId), transport),
    enabled: Boolean(transport && summonerId && championId > 0),
  }).data
  const baseSkin = skins?.find(({ isBase }) => {
    return isBase
  })
  // Arena's Valentía has no skins: the client's round art
  const championArt = championId === BRAVERY_CHAMPION_ID ? BRAVERY_CIRCLE_URL : tile(baseSkin?.tilePath)
  const skin = findSkinOf(skins ?? [], selection.skinId || championId * 1000)
  const page = pages.find((each) => {
    return each.id === currentPage?.id
  })
  const keystone = page ? perks?.get(page.selectedPerkIds[0] ?? 0) : undefined
  const ward = champSelect.wardSkins.find((each) => {
    return each.id === selection.wardSkinId
  })

  // NEXT opens the first section still missing its pick, in the tabs' order
  const missing = [
    { isMissing: championId === 0, tab: 'champion' },
    { isMissing: !selection.spell1Id || !selection.spell2Id, tab: 'spell' },
    { isMissing: !champSelect.runeTarget.suppressesRunes && !keystone, tab: 'rune' },
    { isMissing: hasWards && !ward, tab: 'ward' },
  ] satisfies { isMissing: boolean; tab: ChampSelectTab }[]
  const next = missing.find(({ isMissing, tab }) => {
    return isMissing && !isStarting && (!isPickingCards || tab === 'champion')
  })?.tab

  const emoteId = EMOTE_WHEEL_SLOTS.map((slot) => {
    return emotes.saved?.[slot] ?? EMPTY_EMOTE_ID
  }).find((id) => {
    return id !== EMPTY_EMOTE_ID
  })
  const emoteArt = emoteCatalog?.find(({ itemId }) => {
    return itemId === emoteId
  })?.imagePath
  const companion = companions.inventory?.selectedLoadoutItem
  // Emotes and companions aren't needed to play, so NEXT doesn't ask for them
  const hasAbilities = champSelect.isArena || champSelect.isAram

  function spell(id: number | null) {
    return id ? resolveSpellIcon(id, champSelect.summonerSpells) : undefined
  }

  function renderPick({ icon, image, label, style, tab }: Pick) {
    if (isPickingCards && tab !== 'champion') {
      return null
    }

    const mark = <Icon name={icon} />
    const open = () => {
      onOpenTab(tab)
    }

    if (image === undefined) {
      return <EmptySlot aria-label={label} disabled={isStarting} icon={mark} style={style} onClick={open} />
    }

    return (
      <button aria-label={label} disabled={isStarting} type="button" {...props(styles.filled, style)} onClick={open}>
        {image === '' ? mark : <FadeImage fallback={tab === 'emote' ? mark : undefined} src={image} style={styles.image} />}
      </button>
    )
  }

  return (
    <ScrollArea contentStyle={styles.content} style={styles.scroll}>
      <div {...props(styles.stage)}>
        {isPickingCards ? null : <PicksDecoration />}

        {championArt ? (
          <button
            aria-label={t('champSelect.champion')}
            disabled={isStarting}
            type="button"
            {...props(styles.filled, styles.champion)}
            onClick={() => {
              onOpenTab('champion')
            }}
          >
            <FadeImage src={championArt} style={styles.image} />
          </button>
        ) : (
          <EmptySlot
            aria-label={t('champSelect.champion')}
            disabled={isStarting}
            icon={<Icon name="champion" />}
            style={styles.champion}
            variant="friend"
            onClick={() => {
              onOpenTab('champion')
            }}
          />
        )}

        {/* Valentía's champion, and so its skin, is revealed at the loading screen */}
        {championId === BRAVERY_CHAMPION_ID
          ? null
          : renderPick({
              icon: 'champion',
              image: tile(skin?.tilePath),
              label: t('champSelect.cosmetics'),
              style: styles.square,
              tab: 'champion',
            })}

        <div {...props(styles.row, styles.spells, isPickingCards && styles.hidden)}>
          {renderPick({
            icon: 'spell',
            image: spell(selection.spell1Id),
            label: t('champSelect.spell1'),
            style: styles.spell,
            tab: 'spell',
          })}

          {renderPick({
            icon: 'spell',
            image: spell(selection.spell2Id),
            label: t('champSelect.spell2'),
            style: styles.spell,
            tab: 'spell',
          })}
        </div>

        <div {...props(styles.row, isPickingCards && styles.hidden)}>
          {champSelect.runeTarget.suppressesRunes
            ? null
            : renderPick({
                icon: 'rune',
                image: keystone ? communityDragonGameDataUrl(keystone.iconPath) : undefined,
                label: t('champSelect.rune'),
                style: styles.square,
                tab: 'rune',
              })}

          {hasWards
            ? renderPick({
                icon: 'sentinel',
                image: ward?.wardImagePath ? communityDragonGameDataUrl(ward.wardImagePath) : undefined,
                label: t('champSelect.wardSkin'),
                style: styles.square,
                tab: 'ward',
              })
            : null}

          {companions.isEnabled
            ? renderPick({
                icon: 'tacticians',
                image: companion?.itemId ? (tile(companion.loadoutsIcon) ?? '') : undefined,
                label: companion?.itemId
                  ? t('champSelect.companions.picked', { name: companion.name })
                  : t('champSelect.companions.title'),
                style: styles.square,
                tab: 'companion',
              })
            : null}

          {emotes.isEnabled
            ? renderPick({
                icon: 'emote',
                image: emoteId === undefined ? undefined : (tile(emoteArt) ?? ''),
                label: t('champSelect.emotes.title'),
                style: styles.square,
                tab: 'emote',
              })
            : null}
        </div>
      </div>

      <ChampSelectAction
        disabled={!next}
        label={t('createLobby.next')}
        secondary={
          hasAbilities
            ? {
                // Valentía's champion isn't known yet
                disabled: championId <= 0,
                label: t('champSelect.abilities.title'),
                onClick: (button) => {
                  keepOpener(button)
                  setConsultedId(championId)
                  setIsAbilitiesOpen(true)
                },
              }
            : undefined
        }
        slot={actionSlot}
        onClick={() => {
          if (next) {
            onOpenTab(next)
          }
        }}
      />

      <AbilitiesSheet
        championId={consultedId}
        finalFocus={finalFocus}
        open={isAbilitiesOpen}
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

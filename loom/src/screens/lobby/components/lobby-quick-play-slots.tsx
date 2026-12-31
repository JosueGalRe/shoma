import { For, Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { localizeSummonerSpells, useLocalizedSummonerSpells } from '@/core/http/cdragon'
import { communityDragonGameDataUrl, useChampions, useRunes } from '@/core/http/ddragon'
import { readQuickPlayKeystone, readRole } from '@/core/lcu/parsers/lobby'
import { createLcuQueryOptions, summonerSpellsDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { ROLE_ICONS, ROLE_LABELS } from '@/features/lobby/role-icons'
import { useTranslation } from '@/i18n'
import { getChampionName, getPerkName, getSpellName, resolvePerkIcon, resolveSpellIcon } from '@/lib/asset-resolver'

import { LobbySlot } from './lobby-slot'

import type { LobbyQuickPlaySlotsProps } from './lobby-screen-types'
import type { QuickPlayPart } from '@/features/lobby/utils/quick-play-slots'

interface SlotPart {
  content: () => JSX.Element
  label: () => string
  option: 0 | 1
  part: QuickPlayPart
}

const OPTIONS = [0, 1] as const
const SPELL_SLOTS = ['first', 'second'] as const
// Figma's 80px places, down to 52 on a 667px-tall screen so the rows and the party switch fit over the bottom action
const SLOT_SIZE = 'clamp(48px, 12dvh - 28px, 80px)'
const SPELL_SIZE = `calc((${SLOT_SIZE} - 4px) / 2)`

// Figma Swift Play "Selection": a member's two options side by side, each its champion, position, two spells and keystone.
// The local player taps a part to pick it
export function LobbyQuickPlaySlots(props: LobbyQuickPlaySlotsProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const spellsQuery = useQuery(() => {
    return createLcuQueryOptions(summonerSpellsDescriptor, transport())
  })
  const localizedSpellsQuery = useLocalizedSummonerSpells()
  const runesQuery = useRunes()
  const championsQuery = useChampions()

  const spells = createMemo(() => {
    return localizeSummonerSpells(readQueryData(spellsQuery) ?? [], readQueryData(localizedSpellsQuery))
  })
  const runes = createMemo(() => {
    return readQueryData(runesQuery) ?? []
  })
  const champions = createMemo(() => {
    return readQueryData(championsQuery) ?? []
  })

  function renderPart({ content, label, option, part }: SlotPart) {
    return (
      <Show
        when={props.onEdit}
        fallback={
          <div role="img" aria-label={label()} {...attrs(styles.part)}>
            {content()}
          </div>
        }
      >
        <button
          aria-label={label()}
          type="button"
          onClick={() => {
            props.onEdit?.(option, part)
          }}
          {...attrs(styles.part, styles.button)}
        >
          {content()}
        </button>
      </Show>
    )
  }

  // D and F, each its own place: tapping one opens the spells on that key, as a role tile opens Select Position on its slot
  function renderSpells(option: 0 | 1, spellIds: () => readonly [number, number]) {
    const names = () => {
      const none = t('lobby.quickPlay.none')

      return spellIds().map((spellId) => {
        return spellId > 0 ? (getSpellName(spellId, spells()) ?? String(spellId)) : none
      })
    }

    return (
      <Show
        when={props.onEdit}
        fallback={
          <div
            role="img"
            aria-label={`${t('lobby.quickPlay.spells')}: ${names().join(', ')}`}
            {...attrs(styles.part, styles.spells)}
          >
            <For each={SPELL_SLOTS}>
              {(_, index) => {
                const spellId = () => {
                  return spellIds()[index()] ?? 0
                }

                return (
                  <LobbySlot
                    image={spellId() > 0 ? resolveSpellIcon(spellId(), spells()) : undefined}
                    picked={spellId() > 0}
                    size="small"
                    style={styles.spell}
                  />
                )
              }}
            </For>
          </div>
        }
      >
        <div {...attrs(styles.part, styles.spells)}>
          <For each={SPELL_SLOTS}>
            {(spellSlot, index) => {
              const spellId = () => {
                return spellIds()[index()] ?? 0
              }

              return (
                <button
                  aria-label={`${t(spellSlot === 'first' ? 'lobby.quickPlay.spellD' : 'lobby.quickPlay.spellF')}: ${names()[index()]}`}
                  type="button"
                  onClick={() => {
                    props.onEdit?.(option, 'spells', spellSlot)
                  }}
                  {...attrs(styles.part, styles.button, styles.spellButton)}
                >
                  <LobbySlot
                    image={spellId() > 0 ? resolveSpellIcon(spellId(), spells()) : undefined}
                    picked={spellId() > 0}
                    size="small"
                    style={styles.spell}
                  />
                </button>
              )
            }}
          </For>
        </div>
      </Show>
    )
  }

  return (
    <div {...attrs(styles.root)}>
      <For each={OPTIONS}>
        {(option) => {
          const slot = () => {
            return props.slots[option]
          }
          const championId = () => {
            return slot()?.championId ?? 0
          }
          const role = () => {
            return readRole(slot()?.positionPreference)
          }
          const keystoneId = () => {
            const currentSlot = slot()

            return currentSlot ? readQuickPlayKeystone(currentSlot.perks) : null
          }

          return (
            <div role="group" aria-label={t('lobby.quickPlay.option', { number: option + 1 })} {...attrs(styles.option)}>
              {renderPart({
                content: () => {
                  const id = championId()

                  return (
                    <LobbySlot
                      icon="champion"
                      image={
                        id > 0 ? communityDragonGameDataUrl(`/lol-game-data/assets/v1/champion-icons/${id}.png`) : undefined
                      }
                      picked={id > 0}
                      style={styles.slot}
                    />
                  )
                },
                label: () => {
                  const id = championId()
                  const none = t('lobby.quickPlay.none')

                  return `${t('lobby.quickPlay.champion')}: ${(id > 0 && getChampionName(id, champions())) || none}`
                },
                option,
                part: 'champion',
              })}

              {renderPart({
                content: () => {
                  const currentRole = role()

                  return <LobbySlot icon={ROLE_ICONS[currentRole]} picked={currentRole !== 'UNSELECTED'} style={styles.slot} />
                },
                label: () => {
                  const currentRole = role()
                  const none = t('lobby.quickPlay.none')

                  return `${t('lobby.quickPlay.position')}: ${
                    currentRole === 'UNSELECTED' ? none : t(ROLE_LABELS[currentRole])
                  }`
                },
                option,
                part: 'position',
              })}

              {renderSpells(option, () => {
                const currentSlot = slot()

                return [currentSlot?.spell1 ?? 0, currentSlot?.spell2 ?? 0]
              })}

              {renderPart({
                content: () => {
                  const currentKeystone = keystoneId()

                  return (
                    <LobbySlot
                      icon="rune"
                      image={currentKeystone === null ? undefined : resolvePerkIcon(currentKeystone, runes())}
                      picked={currentKeystone !== null}
                      style={styles.slot}
                    />
                  )
                },
                label: () => {
                  const currentKeystone = keystoneId()
                  const none = t('lobby.quickPlay.none')

                  return `${t('lobby.quickPlay.rune')}: ${
                    (currentKeystone !== null && getPerkName(currentKeystone, runes())) || none
                  }`
                },
                option,
                part: 'rune',
              })}
            </div>
          )
        }}
      </For>
    </div>
  )
}

const styles = create({
  button: {
    WebkitTapHighlightColor: 'transparent',
    backgroundColor: 'transparent',
    borderWidth: 0,
    cursor: 'pointer',
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 0,
    touchAction: 'manipulation',
  },
  // Figma: a 96 wide column with 8 around, 15 between its places
  option: {
    backgroundColor: color.sheet,
    display: 'flex',
    flexDirection: 'column',
    gap: 'clamp(8px, 2.4dvh - 7px, 15px)',
    padding: 8,
  },
  part: {
    display: 'block',
    margin: 0,
  },
  root: {
    display: 'flex',
    gap: 16,
    marginBlockStart: 'clamp(12px, 4.8dvh - 20px, 24px)',
  },
  slot: {
    height: SLOT_SIZE,
    width: SLOT_SIZE,
  },
  spell: {
    height: SPELL_SIZE,
    width: SPELL_SIZE,
  },
  // On a short phone each is 22px: the taps around it count too, up to its neighbors (WCAG's minimum is 24)
  spellButton: {
    '::before': { content: '""', insetBlock: -4, insetInline: -2, position: 'absolute' },
    position: 'relative',
  },
  spells: {
    display: 'flex',
    gap: 4,
  },
})

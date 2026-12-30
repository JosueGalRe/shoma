import { For } from '@solidjs/web'
import { createMemo, createSignal } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/solid-query'

import { createLcuQueryOptions, currentSummonerDescriptor } from '@/core/lcu/queries'
import { useNavigationStore } from '@/core/navigation'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { InfoSheet } from '@/features/champ-select/components/info-sheet'
import { readQueryData } from '@/features/lobby/hooks/use-lobby-support'
import { useTranslation } from '@/i18n'
import { resolveSpellIcon } from '@/lib/asset-resolver'

import { QuickPlayScreen } from './quick-play-screen'
import { assignSpell } from './quick-play-screen-utils'
import { QuickPlaySpellOption } from './quick-play-spell-option'

import type { QuickPlaySpellPickerProps } from './quick-play-screen-types'
import type { SummonerSpell } from '@/core/lcu/queries/summoner'
import type { RoleSlot } from '@/features/lobby/utils/compute-role-preferences'

const SLOT_INDEX = { first: 0, second: 1 } as const

// Figma "Spells Selection", laid out as Select Position: the option's two summoner spells by key. A pick lands on the key
// Whose spell opened the screen, then moves on to the other while that one is empty; the other key's spell swaps keys with
// It. Spells above the player's level are locked, as the client locks them
export function QuickPlaySpellScreen(props: QuickPlaySpellPickerProps) {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const transport = useSharedLCUTransport()
  const summonerQuery = useQuery(() => {
    return createLcuQueryOptions(currentSummonerDescriptor, transport())
  })
  const summonerLevel = createMemo(() => {
    const level = readQueryData(summonerQuery)?.summonerLevel

    return typeof level === 'number' ? level : null
  })
  // Kept after closing, so the sheet keeps its text while it slides away
  const [info, setInfo] = createSignal<SummonerSpell>()
  const [isInfoOpen, setIsInfoOpen] = createSignal(false)
  const saved = createMemo(() => {
    return props.quickPlay.slots[props.option]
  })
  const current = createMemo<[number, number]>(() => {
    const currentSlot = saved()

    return [currentSlot?.spell1 ?? 0, currentSlot?.spell2 ?? 0]
  })
  // Only the keys picked here: the others stay as the option has them by then
  const [changed, setChanged] = createSignal<[number?, number?]>([])
  // The option may have taken for one key what's picked for the other
  const picked = createMemo<[number, number]>(() => {
    const currentPair = current()
    const currentChanged = changed()
    const changedPair: [number, number] = [currentChanged[0] ?? currentPair[0], currentChanged[1] ?? currentPair[1]]

    return changedPair[0] === changedPair[1] ? currentPair : changedPair
  })
  const [slot, setSlot] = createSignal<RoleSlot>(() => {
    return props.slot
  })

  function isLocked(spell: SummonerSpell) {
    const level = summonerLevel()

    return level !== null && (spell.summonerLevel ?? 0) > level
  }

  function goToLobby() {
    navigation.goBack({ screen: 'lobby' })
  }

  function handlePick(spellId: number) {
    const currentSlot = slot()
    const currentPair = current()
    const next = assignSpell(picked(), currentSlot, spellId)
    const other: RoleSlot = currentSlot === 'first' ? 'second' : 'first'

    setChanged([next[0] === currentPair[0] ? undefined : next[0], next[1] === currentPair[1] ? undefined : next[1]])

    if (next[SLOT_INDEX[other]] === 0) {
      setSlot(other)
    }
  }

  function readSlot(spellId: number): RoleSlot | null {
    const currentPicked = picked()

    if (spellId === currentPicked[0]) {
      return 'first'
    }

    return spellId === currentPicked[1] ? 'second' : null
  }

  const infoBody = createMemo(() => {
    const currentInfo = info()

    return [
      currentInfo?.description,
      currentInfo && isLocked(currentInfo)
        ? t('lobby.quickPlay.unlocksAtLevel', { level: currentInfo.summonerLevel })
        : undefined,
    ]
      .filter(Boolean)
      .join('\n\n')
  })

  return (
    <QuickPlayScreen
      confirmDisabled={picked().includes(0) || props.quickPlay.isPending}
      hasError={props.quickPlay.error !== null}
      subtitle={t(slot() === 'first' ? 'lobby.quickPlay.spellD' : 'lobby.quickPlay.spellF')}
      title={t('lobby.quickPlay.selectSpells')}
      onConfirm={() => {
        const currentPicked = picked()
        const currentSaved = saved()

        if (currentPicked[0] === currentSaved?.spell1 && currentPicked[1] === currentSaved.spell2) {
          goToLobby()

          return
        }

        props.quickPlay.setSpells(props.option, currentPicked, goToLobby)
      }}
    >
      <div role="group" aria-label={t('lobby.quickPlay.spells')} {...attrs(styles.grid)}>
        <For each={props.quickPlay.spells}>
          {(spell) => {
            const locked = () => {
              return isLocked(spell)
            }

            return (
              <QuickPlaySpellOption
                caption={locked() ? t('lobby.quickPlay.levelLock', { level: spell.summonerLevel }) : null}
                infoLabel={t('lobby.quickPlay.aboutSpell', { name: spell.name })}
                locked={locked()}
                slot={readSlot(spell.id)}
                spell={spell}
                spellIcon={resolveSpellIcon(spell.id, props.quickPlay.spells)}
                onInfoClick={() => {
                  setInfo(spell)
                  setIsInfoOpen(true)
                }}
                onPick={() => {
                  handlePick(spell.id)
                }}
              />
            )
          }}
        </For>
      </div>

      <InfoSheet body={infoBody()} open={isInfoOpen()} title={info()?.name ?? ''} onOpenChange={setIsInfoOpen} />
    </QuickPlayScreen>
  )
}

const styles = create({
  // Three to a row, the way Select Position sets its lanes two to a row
  grid: {
    columnGap: 8,
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    rowGap: 16,
  },
})

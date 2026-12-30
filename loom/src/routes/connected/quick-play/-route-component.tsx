import { Match, Show, Switch } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { useNavigationStore } from '@/core/navigation'
import { useQuickPlaySlots } from '@/features/lobby/hooks/use-quick-play-slots'

import { QuickPlayChampionScreen } from './-components/quick-play-champion-screen'
import { QuickPlayPositionScreen } from './-components/quick-play-position-screen'
import { QuickPlayRuneScreen } from './-components/quick-play-rune-screen'
import { QuickPlaySpellScreen } from './-components/quick-play-spell-screen'

import type { SlotKey } from '@/core/navigation'
import type { QuickPlayPart } from '@/features/lobby/utils/quick-play-slots'

interface QuickPlayParams {
  option: 0 | 1
  part: QuickPlayPart
  slot: SlotKey
}

const DEFAULT_PARAMS: QuickPlayParams = {
  option: 0,
  part: 'champion',
  slot: 'first',
}

// Figma Swift Play pickers: one part of one of the local player's two options, saved on confirm
export function QuickPlayRouteComponent() {
  const navigation = useNavigationStore()
  const params = createMemo<QuickPlayParams>(() => {
    const current = navigation.screen

    if (current.screen === 'quick-play') {
      return {
        option: current.option,
        part: current.part,
        slot: current.slot,
      }
    }

    return DEFAULT_PARAMS
  })
  // Here, so a save goes on and ends with its picker started again
  const quickPlay = useQuickPlaySlots(() => {
    return { option: params().option, part: params().part }
  })
  const pickerKey = createMemo(() => {
    return `${params().option}:${quickPlay.draft}`
  })

  return (
    <Show when={quickPlay.isOffered}>
      <Switch
        fallback={
          <Show when={pickerKey()} keyed>
            <QuickPlayChampionScreen option={params().option} quickPlay={quickPlay} />
          </Show>
        }
      >
        <Match when={params().part === 'position'}>
          <Show when={pickerKey()} keyed>
            <QuickPlayPositionScreen option={params().option} quickPlay={quickPlay} />
          </Show>
        </Match>

        <Match when={params().part === 'rune'}>
          <QuickPlayRuneScreen option={params().option} quickPlay={quickPlay} />
        </Match>

        <Match when={params().part === 'spells'}>
          <Show when={pickerKey()} keyed>
            <QuickPlaySpellScreen option={params().option} quickPlay={quickPlay} slot={params().slot} />
          </Show>
        </Match>
      </Switch>
    </Show>
  )
}

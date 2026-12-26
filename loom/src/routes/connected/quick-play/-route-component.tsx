import { useSearch } from '@tanstack/react-router'

import { useQuickPlaySlots } from '@/features/lobby/hooks/use-quick-play-slots'

import { QuickPlayChampionScreen } from './-components/quick-play-champion-screen'
import { QuickPlayPositionScreen } from './-components/quick-play-position-screen'
import { QuickPlayRuneScreen } from './-components/quick-play-rune-screen'
import { QuickPlaySpellScreen } from './-components/quick-play-spell-screen'

// Figma Swift Play pickers: one part of one of the local player's two options, saved on confirm
export function QuickPlayRouteComponent() {
  const { option, part, slot } = useSearch({ from: '/connected/quick-play' })
  // Here, so a save goes on and ends with its picker started again
  const quickPlay = useQuickPlaySlots({ option, part })
  const { draft, isOffered } = quickPlay

  if (!isOffered) {
    return null
  }

  if (part === 'position') {
    return <QuickPlayPositionScreen key={draft} option={option} quickPlay={quickPlay} />
  }

  if (part === 'rune') {
    return <QuickPlayRuneScreen option={option} quickPlay={quickPlay} />
  }

  if (part === 'spells') {
    return <QuickPlaySpellScreen key={draft} option={option} quickPlay={quickPlay} slot={slot} />
  }

  return <QuickPlayChampionScreen key={draft} option={option} quickPlay={quickPlay} />
}

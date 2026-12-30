import { type Accessor, createEffect, createMemo } from 'solid-js'

import { useUiStore } from '@/core/state/ui-store'

import { useNavigationStore } from './navigation-store'

import type { SocialHistoryLevel } from './navigation-types'

// Keeps Social and Chat overlays synchronized with browser Back history without changing the URL.
export function useSocialHistory(waiting: Accessor<boolean>, docked: Accessor<boolean>): void {
  const ui = useUiStore()
  const navigation = useNavigationStore()

  // A chat open beside the screens moves over Social once the viewport narrows below the docked width.
  createEffect(
    () => {
      return { docked: docked(), openChatOpen: ui.openChat.open, waiting: waiting() }
    },
    ({ docked: isDocked, openChatOpen, waiting: isWaiting }) => {
      navigation.setSocialListLevel(isDocked ? 0 : 1)
      navigation.setSocialWaiting(isWaiting)

      if (!isDocked && openChatOpen) {
        ui.setSocialOpen(true)
      }
    },
  )

  const targetLevel = createMemo<SocialHistoryLevel>(() => {
    if (waiting()) {
      return 0
    }

    const listLevel: 0 | 1 = docked() ? 0 : 1

    if (ui.openChat.open) {
      return listLevel === 1 ? 2 : 1
    }

    return ui.isSocialOpen && listLevel === 1 ? 1 : 0
  })

  createEffect(
    () => {
      return { level: targetLevel(), screen: navigation.screen.screen }
    },
    ({ level }) => {
      navigation.syncSocialHistory(level)
    },
  )
}

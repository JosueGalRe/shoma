import { useEffect, useEffectEvent, useLayoutEffect } from 'react'

import { type AnyRouter, type RouterHistory, useRouter } from '@tanstack/react-router'

import { useUiStore } from '@/core/state/ui-store'

import { useSocialDocked } from './use-social-docked'

declare module '@tanstack/react-router' {
  interface HistoryState {
    // How many of Social's levels are open over the screen: itself (not beside the screens, where it always is), a chat
    socialLevel?: number
  }
}

// What each history is in the middle of, as the browser goes back later: until then the entry is still the one before.
// Going over closed levels, or going back for the screen that takes the place of the one under them
const pending = new WeakMap<RouterHistory, 'over' | 'replace'>()

// Puts another screen in the place of the current one: from the entry under Social's levels, which would otherwise stay
// Behind it with the old screen. Those still open get theirs again over the new one
export function replaceUnderSocial(history: RouterHistory, replace: () => void): void {
  const level = history.location.state.socialLevel ?? 0
  const isBusy = pending.has(history)

  if (!isBusy && level === 0) {
    replace()

    return
  }

  const unsubscribe = history.subscribe(() => {
    unsubscribe()

    if (isBusy) {
      queueMicrotask(() => {
        replaceUnderSocial(history, replace)
      })
    } else {
      replace()
    }
  })

  if (!isBusy) {
    pending.set(history, 'replace')
    history.flush()
    history.go(-level)
  }
}

// Over closed levels' entries
function goOver(router: AnyRouter, delta: number): void {
  const { history } = router

  pending.set(history, 'over')
  // The screen's own fade, still on its way, would be cut short by the next entry's of the same screen
  router.shouldViewTransition = false
  // An entry still on its way to the browser would be the one it leaves from
  history.flush()
  history.go(delta)
}

function readIndex({ state }: RouterHistory['location']): number {
  const { __TSR_index: index } = state

  return index
}

// An entry in the browser's history for each level of Social, so Back closes the chat, then Social, then leaves the
// Screen. The store says what's open; closed any other way, or waiting under a sheet, their entries are gone back over
export function useSocialHistory(waiting: boolean): void {
  const router = useRouter()
  const { history } = router
  const docked = useSocialDocked()
  const listLevel = docked ? 0 : 1
  const readLevel = ({ isSocialOpen, openChat }: ReturnType<typeof useUiStore.getState>) => {
    if (waiting) {
      return 0
    }

    if (openChat.open) {
      return listLevel + 1
    }

    return isSocialOpen ? listLevel : 0
  }
  const level = useUiStore(readLevel)

  const sync = useEffectEvent((openLevel: number, isPlayersBack: boolean, hasScreenAhead = false) => {
    const { href, pathname, state } = history.location
    const entryLevel = state.socialLevel ?? 0

    // Disconnecting leaves for the code form, which Social isn't over
    if (pending.has(history) || entryLevel === openLevel || !pathname.startsWith('/connected')) {
      return
    }

    if (entryLevel > openLevel) {
      goOver(router, hasScreenAhead ? 1 : openLevel - entryLevel)

      return
    }

    if (!isPlayersBack) {
      for (let next = entryLevel + 1; next <= openLevel; next += 1) {
        // Entries pushed in the same tick become one
        history.flush()
        history.push(href, { socialLevel: next })
      }

      return
    }

    const { openChat, setOpenChat, setSocialOpen } = useUiStore.getState()

    setOpenChat({ ...openChat, open: false })

    if (entryLevel < listLevel) {
      setSocialOpen(false)
    }
  })

  const syncEntry = useEffectEvent((isPlayersBack: boolean, hasScreenAhead?: boolean) => {
    sync(readLevel(useUiStore.getState()), isPlayersBack, hasScreenAhead)
  })

  // A chat open beside the screens is over Social once there's no room for the panel
  useLayoutEffect(() => {
    const { openChat, setSocialOpen } = useUiStore.getState()

    if (!docked && openChat.open) {
      setSocialOpen(true)
    }
  }, [docked])

  useEffect(() => {
    sync(level, false)
  }, [level])

  useEffect(() => {
    let index = readIndex(history.location)
    // Shortcut: the last entry known, so after a reload Forward stops at closed levels until something is pushed; the
    // Browser doesn't say how many are ahead
    let lastIndex = index

    return history.subscribe(({ action, location }) => {
      const previousIndex = index

      index = readIndex(location)
      lastIndex = action.type === 'PUSH' ? index : Math.max(index, lastIndex)

      if (action.type === 'PUSH' || action.type === 'REPLACE') {
        if (action.type === 'REPLACE' && pending.get(history) === 'replace') {
          pending.delete(history)
        }

        // Another screen under what's still open. Once whoever navigates is done, as they may close it too
        queueMicrotask(() => {
          syncEntry(false)
        })

        return
      }

      // The new screen is about to take this entry
      if (pending.get(history) === 'replace') {
        return
      }

      // Forward over levels closed since, to the screen opened from them
      syncEntry(!pending.delete(history), index > previousIndex && index < lastIndex)
    })
  }, [history])
}

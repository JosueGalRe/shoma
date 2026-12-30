import { flush } from 'solid-js'

import { createSolidStore } from '@/core/state/create-solid-store'
import { useRelayStore } from '@/core/state/relay-store'
import { useUiStore } from '@/core/state/ui-store'
import { QUICK_PLAY_PARTS, type QuickPlayPart } from '@/features/lobby/utils/quick-play-slots'
import { isRecord } from '@/lib/type-guards'

import {
  type AppScreen,
  areScreensEqual,
  isConnectedScreen,
  type NavigationHistoryState,
  type NavigationState,
  type NavigationStore,
  type SocialHistoryLevel,
} from './navigation-types'

import type { ConnectView } from '@/features/connect/connect-types'

interface PendingReplace {
  screen: AppScreen
  url: string
}

let pendingReplace: PendingReplace | null = null
let pendingScreen: NavigationState | null = null
let pendingGoOver = false
let socialListLevel: 0 | 1 = 1
let socialWaiting = false
let lastKnownIndex = 0
let historyInitialized = false
let isInsideViewTransition = false

function isConnectView(value: unknown): value is ConnectView {
  return value === 'scan' || value === 'sessions'
}

function isQuickPlayPart(value: unknown): value is QuickPlayPart {
  return (
    typeof value === 'string' &&
    QUICK_PLAY_PARTS.some((part) => {
      return part === value
    })
  )
}

function isSlotKey(value: unknown): value is 'first' | 'second' {
  return value === 'first' || value === 'second'
}

function isSocialHistoryLevel(value: unknown): value is SocialHistoryLevel {
  return value === 0 || value === 1 || value === 2
}

function isAppScreen(value: unknown): value is AppScreen {
  if (!isRecord(value) || typeof value.screen !== 'string') {
    return false
  }

  switch (value.screen) {
    case 'connect': {
      return value.view === undefined || isConnectView(value.view)
    }

    case 'lobby':
    case 'create-lobby':
    case 'champ-select': {
      return true
    }

    case 'select-position': {
      return isSlotKey(value.slot)
    }

    case 'quick-play': {
      return (value.option === 0 || value.option === 1) && isQuickPlayPart(value.part) && isSlotKey(value.slot)
    }

    default: {
      return false
    }
  }
}

function isNavigationHistoryState(value: unknown): value is NavigationHistoryState {
  if (!isRecord(value)) {
    return false
  }

  return (
    value.shomaNav === true &&
    typeof value.index === 'number' &&
    isSocialHistoryLevel(value.socialLevel) &&
    isAppScreen(value.screen)
  )
}

// Strict single `code` param parsing: duplicate `?code=` params are ignored, and the value stays raw text.
export function readPairingCodeFromSearch(searchText: string): string | undefined {
  const codes = new URLSearchParams(searchText).getAll('code')

  return codes.length === 1 ? codes[0] : undefined
}

function buildAppUrl(options?: { stripCode?: boolean }): string {
  if (typeof globalThis.location === 'undefined') {
    return '/'
  }

  const params = new URLSearchParams(globalThis.location.search)

  if (options?.stripCode) {
    params.delete('code')
  }

  const query = params.toString()

  return query.length > 0 ? `/?${query}` : '/'
}

function readCurrentPairingCode(): string | undefined {
  if (typeof globalThis.location === 'undefined') {
    return undefined
  }

  return readPairingCodeFromSearch(globalThis.location.search)
}

function canUseViewTransitions(): boolean {
  if (typeof document === 'undefined') {
    return false
  }

  const startViewTransition = Reflect.get(document, 'startViewTransition')

  if (typeof startViewTransition !== 'function') {
    return false
  }

  if (typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return false
  }

  return true
}

function runWithViewTransition(shouldTransition: boolean, update: () => void): void {
  if (!shouldTransition || isInsideViewTransition || !canUseViewTransitions()) {
    update()

    return
  }

  try {
    const transition = document.startViewTransition(() => {
      isInsideViewTransition = true

      try {
        update()
        flush()
      } finally {
        isInsideViewTransition = false
      }
    })

    // Test mocks may only provide updateCallbackDone; guard optional promises defensively.
    Reflect.get(transition, 'ready')?.catch?.(() => {})
    Reflect.get(transition, 'finished')?.catch?.(() => {})
    Reflect.get(transition, 'updateCallbackDone')?.catch?.(() => {})
  } catch {
    update()
  }
}

// History moves immediately. A later navigation can supersede the deferred screen update.
function showScreen(next: NavigationState, shouldTransition: boolean): void {
  pendingScreen = next

  runWithViewTransition(shouldTransition, () => {
    if (pendingScreen === next) {
      pendingScreen = null
      useNavigationStore.setState(next)
    }
  })
}

function writeHistory(mode: 'push' | 'replace', snapshot: NavigationHistoryState, url: string): void {
  if (typeof globalThis.history === 'undefined') {
    return
  }

  try {
    if (mode === 'push') {
      globalThis.history.pushState(snapshot, '', url)
    } else {
      globalThis.history.replaceState(snapshot, '', url)
    }
  } catch {
    // Ignore SecurityError in constrained environments
  }
}

function readCurrentUiSocialLevel(): SocialHistoryLevel {
  if (socialWaiting) {
    return 0
  }

  const { isSocialOpen, openChat } = useUiStore.getState()

  if (openChat.open) {
    return socialListLevel === 1 ? 2 : 1
  }

  if (isSocialOpen && socialListLevel === 1) {
    return 1
  }

  return 0
}

function closeOverlaysToLevel(entryLevel: SocialHistoryLevel): void {
  const { openChat, setOpenChat, setSocialOpen } = useUiStore.getState()

  if (entryLevel < socialListLevel + 1 && openChat.open) {
    setOpenChat({ ...openChat, open: false })
  }

  if (entryLevel < socialListLevel) {
    setSocialOpen(false)
  }
}

export const useNavigationStore = createSolidStore<NavigationStore>((set, get) => {
  return {
    clearPairingCode() {
      const current = get()

      if (current.pairingCode === undefined) {
        return
      }

      set({ pairingCode: undefined })

      const snapshot: NavigationHistoryState = {
        index: current.historyIndex,
        screen: current.screen,
        shomaNav: true,
        socialLevel: current.historySocialLevel,
      }

      writeHistory('replace', snapshot, buildAppUrl({ stripCode: true }))
    },
    goBack(fallback) {
      const current = get()

      if ((pendingScreen ?? current).historyIndex > 0 && typeof globalThis.history?.back === 'function') {
        globalThis.history.back()

        return
      }

      if (fallback) {
        current.replaceScreen(fallback)
      }
    },
    historyIndex: 0,
    historySocialLevel: 0,
    pairingCode: readCurrentPairingCode(),
    pushScreen(next, options) {
      const current = pendingScreen ?? get()

      if (areScreensEqual(current.screen, next)) {
        return
      }

      const nextIndex = current.historyIndex + 1
      const shouldTransition = options?.transition !== false && current.screen.screen !== next.screen

      lastKnownIndex = nextIndex

      showScreen(
        { historyIndex: nextIndex, historySocialLevel: 0, pairingCode: current.pairingCode, screen: next },
        shouldTransition,
      )

      writeHistory(
        'push',
        {
          index: nextIndex,
          screen: next,
          shomaNav: true,
          socialLevel: 0,
        },
        buildAppUrl(),
      )
    },
    replaceScreen(next, options) {
      const current = pendingScreen ?? get()
      const url = buildAppUrl({ stripCode: options?.stripCode })
      const shouldTransition = options?.transition !== false && current.screen.screen !== next.screen
      const nextPairingCode = options?.stripCode ? undefined : current.pairingCode

      showScreen(
        {
          historyIndex: current.historyIndex,
          historySocialLevel: current.historySocialLevel,
          pairingCode: nextPairingCode,
          screen: next,
        },
        shouldTransition,
      )

      if (current.historySocialLevel > 0 && typeof globalThis.history?.go === 'function') {
        pendingReplace = { screen: next, url }
        globalThis.history.go(-current.historySocialLevel)

        return
      }

      writeHistory(
        'replace',
        {
          index: current.historyIndex,
          screen: next,
          shomaNav: true,
          socialLevel: 0,
        },
        url,
      )
    },
    screen: { screen: 'connect' },
    setSocialListLevel(listLevel) {
      socialListLevel = listLevel
    },
    setSocialWaiting(waiting) {
      socialWaiting = waiting
    },
    syncSocialHistory(targetLevel) {
      const current = get()

      if (!isConnectedScreen(current.screen) || pendingScreen !== null || pendingReplace !== null || pendingGoOver) {
        return
      }

      const currentLevel = current.historySocialLevel

      if (currentLevel === targetLevel) {
        return
      }

      if (targetLevel > currentLevel) {
        let nextIndex = current.historyIndex

        for (let level = currentLevel + 1; level <= targetLevel; level += 1) {
          nextIndex += 1

          const socialLevel: SocialHistoryLevel = level === 2 ? 2 : 1

          writeHistory(
            'push',
            {
              index: nextIndex,
              screen: current.screen,
              shomaNav: true,
              socialLevel,
            },
            buildAppUrl(),
          )
        }

        lastKnownIndex = nextIndex

        set({
          historyIndex: nextIndex,
          historySocialLevel: targetLevel,
        })

        return
      }

      if (typeof globalThis.history?.go === 'function') {
        pendingGoOver = true
        globalThis.history.go(targetLevel - currentLevel)
      } else {
        set({ historySocialLevel: targetLevel })
      }
    },
  }
})

function scheduleSocialResync(): void {
  queueMicrotask(() => {
    useNavigationStore.getState().syncSocialHistory(readCurrentUiSocialLevel())
  })
}

function handlePopState(event: PopStateEvent): void {
  const current = pendingScreen ?? useNavigationStore.getState()
  const nextEntry = isNavigationHistoryState(event.state) ? event.state : null
  const previousIndex = current.historyIndex
  const { status } = useRelayStore.getState()
  const destination = pendingReplace?.screen ?? nextEntry?.screen

  pendingScreen = null

  // A saved code may still be waiting for approval.
  if (destination && isConnectedScreen(destination) && status !== 'connected' && status !== 'lost') {
    pendingGoOver = false
    pendingReplace = null
    lastKnownIndex = 0

    const screen: AppScreen = { screen: 'connect' }

    useNavigationStore.setState({ historyIndex: 0, historySocialLevel: 0, screen })
    writeHistory('replace', { index: 0, screen, shomaNav: true, socialLevel: 0 }, buildAppUrl())

    return
  }

  if (nextEntry) {
    lastKnownIndex = Math.max(lastKnownIndex, nextEntry.index, previousIndex)
  }

  if (pendingReplace !== null) {
    const queued = pendingReplace

    pendingReplace = null

    const index = nextEntry?.index ?? Math.max(0, current.historyIndex - current.historySocialLevel)

    useNavigationStore.setState({
      historyIndex: index,
      historySocialLevel: 0,
      pairingCode: current.pairingCode,
      screen: queued.screen,
    })

    writeHistory(
      'replace',
      {
        index,
        screen: queued.screen,
        shomaNav: true,
        socialLevel: 0,
      },
      queued.url,
    )

    scheduleSocialResync()

    return
  }

  if (!nextEntry) {
    return
  }

  const wasGoOver = pendingGoOver

  pendingGoOver = false

  const uiLevel = readCurrentUiSocialLevel()

  // Skip over closed overlay levels BEFORE updating `screen` or starting a ViewTransition so
  // Gameflow redirection never reacts to a skipped entry and no transition is cut short.
  if (nextEntry.socialLevel > uiLevel && typeof globalThis.history?.go === 'function') {
    const isMovingForward = nextEntry.index > previousIndex
    const hasScreenAhead = isMovingForward && nextEntry.index < lastKnownIndex

    useNavigationStore.setState({
      historyIndex: nextEntry.index,
      historySocialLevel: nextEntry.socialLevel,
    })

    pendingGoOver = true
    globalThis.history.go(hasScreenAhead ? 1 : uiLevel - nextEntry.socialLevel)

    return
  }

  const shouldTransition = !wasGoOver && current.screen.screen !== nextEntry.screen.screen

  showScreen(
    {
      historyIndex: nextEntry.index,
      historySocialLevel: nextEntry.socialLevel,
      pairingCode: current.pairingCode,
      screen: nextEntry.screen,
    },
    shouldTransition,
  )

  if (nextEntry.socialLevel < uiLevel) {
    if (wasGoOver) {
      scheduleSocialResync()
    } else {
      closeOverlaysToLevel(nextEntry.socialLevel)
    }
  }
}

export function initNavigationHistory(): void {
  if (historyInitialized || typeof globalThis.window === 'undefined') {
    return
  }

  historyInitialized = true

  const existing = isNavigationHistoryState(globalThis.history.state) ? globalThis.history.state : null
  const current = useNavigationStore.getState()
  const initialIndex = existing?.index ?? 0

  lastKnownIndex = initialIndex

  useNavigationStore.setState({
    historyIndex: initialIndex,
    historySocialLevel: 0,
  })

  writeHistory(
    'replace',
    {
      index: initialIndex,
      screen: current.screen,
      shomaNav: true,
      socialLevel: 0,
    },
    buildAppUrl(),
  )

  globalThis.window.addEventListener('popstate', handlePopState)
}

export function resetNavigationForTest(options?: { pairingCode?: string; screen?: AppScreen }): void {
  pendingReplace = null
  pendingScreen = null
  pendingGoOver = false
  socialListLevel = 1
  socialWaiting = false
  lastKnownIndex = 0

  const nextScreen: AppScreen = options?.screen ?? { screen: 'connect' }
  const nextCode = options && 'pairingCode' in options ? options.pairingCode : readCurrentPairingCode()

  useNavigationStore.setState({
    historyIndex: 0,
    historySocialLevel: 0,
    pairingCode: nextCode,
    screen: nextScreen,
  })
}

export function canNavigationGoBack(): boolean {
  return useNavigationStore.state.historyIndex > 0
}

import { type Accessor, createMemo, createSignal, onSettled } from 'solid-js'

import { normalizeSeconds } from './use-countdown-utils'

import type { UseCountdownResult } from './use-countdown-types'

export type { UseCountdownResult } from './use-countdown-types'

interface CountdownState {
  endsAt: number
  hasExpired: boolean
  initial: number
  isRunning: boolean
  remaining: number
}

const TICK_INTERVAL_MS = 250

function createCountdownState(seconds: number): CountdownState {
  const now = Date.now()

  return {
    endsAt: now + seconds * 1000,
    hasExpired: false,
    initial: seconds,
    isRunning: seconds > 0,
    remaining: seconds,
  }
}

// It starts over with other seconds, or with another clockKey: two clocks in a row may start with the same ones.
// Tracks wall-clock `endsAt` so returning from a backgrounded mobile tab snaps immediately to the true remaining time.
export function useCountdown(
  initialSeconds: Accessor<number> | number,
  onExpire?: () => void,
  clockKey: Accessor<string> | string = '',
): UseCountdownResult {
  const readInitialSeconds = createMemo(() => {
    const raw = typeof initialSeconds === 'function' ? initialSeconds() : initialSeconds

    return normalizeSeconds(raw)
  })

  const readClock = createMemo(() => {
    const key = typeof clockKey === 'function' ? clockKey() : clockKey

    return `${key}:${readInitialSeconds()}`
  })

  // Writable derived signal: resets synchronously on the exact frame initialSeconds or clockKey changes.
  const [state, setState] = createSignal<CountdownState>(() => {
    readClock()

    return createCountdownState(readInitialSeconds())
  })

  function syncWithClock() {
    let didExpire = false

    setState((current) => {
      if (!current.isRunning || current.remaining <= 0) {
        return current
      }

      const nextRemaining = Math.max(0, Math.ceil((current.endsAt - Date.now()) / 1000))

      if (nextRemaining === current.remaining) {
        return current
      }

      didExpire = nextRemaining === 0 && !current.hasExpired

      return {
        ...current,
        hasExpired: current.hasExpired || didExpire,
        isRunning: nextRemaining > 0,
        remaining: nextRemaining,
      }
    })

    // Only a tick reaches 0 while running: start and reset with 0 leave it stopped
    if (didExpire) {
      onExpire?.()
    }
  }

  function handleVisibilityChange() {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      syncWithClock()
    }
  }

  onSettled(() => {
    const interval = globalThis.setInterval(syncWithClock, TICK_INTERVAL_MS)

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    if (typeof globalThis.addEventListener === 'function') {
      globalThis.addEventListener('focus', syncWithClock)
      globalThis.addEventListener('pageshow', syncWithClock)
    }

    return () => {
      globalThis.clearInterval(interval)

      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }

      if (typeof globalThis.removeEventListener === 'function') {
        globalThis.removeEventListener('focus', syncWithClock)
        globalThis.removeEventListener('pageshow', syncWithClock)
      }
    }
  })

  const start = (seconds?: number) => {
    const nextRemaining = normalizeSeconds(seconds ?? readInitialSeconds())

    setState(createCountdownState(nextRemaining))
  }

  const stop = () => {
    setState((current) => {
      return {
        ...current,
        isRunning: false,
      }
    })
  }

  const reset = (seconds?: number) => {
    const nextRemaining = normalizeSeconds(seconds ?? readInitialSeconds())

    setState(createCountdownState(nextRemaining))
  }

  return {
    get elapsed() {
      const current = state()

      return Math.max(0, current.initial - current.remaining)
    },
    get isActive() {
      const current = state()

      return current.isRunning && current.remaining > 0
    },
    get remaining() {
      return state().remaining
    },
    reset,
    start,
    stop,
  }
}

import { type Accessor, createMemo, createSignal, onSettled } from 'solid-js'

import { normalizeSeconds } from './use-countdown-utils'

import type { UseCountdownResult } from './use-countdown-types'

export type { UseCountdownResult } from './use-countdown-types'

interface CountdownState {
  hasExpired: boolean
  initial: number
  isRunning: boolean
  remaining: number
}

// It starts over with other seconds, or with another clockKey: two clocks in a row may start with the same ones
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

    const seconds = readInitialSeconds()

    return {
      hasExpired: false,
      initial: seconds,
      isRunning: seconds > 0,
      remaining: seconds,
    }
  })

  onSettled(() => {
    const interval = globalThis.setInterval(() => {
      let didExpire = false

      setState((current) => {
        if (!current.isRunning || current.remaining <= 0) {
          return current
        }

        const nextRemaining = Math.max(0, current.remaining - 1)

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
    }, 1000)

    return () => {
      globalThis.clearInterval(interval)
    }
  })

  const start = (seconds?: number) => {
    const nextRemaining = normalizeSeconds(seconds ?? readInitialSeconds())

    setState({
      hasExpired: false,
      initial: nextRemaining,
      isRunning: nextRemaining > 0,
      remaining: nextRemaining,
    })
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

    setState({
      hasExpired: false,
      initial: nextRemaining,
      isRunning: nextRemaining > 0,
      remaining: nextRemaining,
    })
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

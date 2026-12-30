import { createEffect, createRoot, createSignal, flush } from 'solid-js'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useCountdown } from './use-countdown'

describe('useCountdown', () => {
  let dispose: (() => void) | null = null

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    dispose?.()
    dispose = null
    vi.useRealTimers()
  })

  it('counts down every second', () => {
    const countdown = createRoot((stop) => {
      dispose = stop

      return useCountdown(5)
    })

    flush()

    expect(countdown.remaining).toBe(5)
    expect(countdown.isActive).toBe(true)

    vi.advanceTimersByTime(2000)
    flush()

    expect(countdown.remaining).toBe(3)
    expect(countdown.elapsed).toBe(2)
  })

  it('calls the latest onExpire callback when reaching zero', () => {
    const firstExpire = vi.fn()
    const secondExpire = vi.fn()
    let activeExpire = firstExpire

    const countdown = createRoot((stop) => {
      dispose = stop

      return useCountdown(2, () => {
        activeExpire()
      })
    })

    flush()
    activeExpire = secondExpire

    vi.advanceTimersByTime(2000)
    flush()

    expect(firstExpire).not.toHaveBeenCalled()
    expect(secondExpire).toHaveBeenCalledTimes(1)
    expect(countdown.isActive).toBe(false)
  })

  it('resets the countdown when initialSeconds changes', () => {
    const [seconds, setSeconds] = createSignal(5)

    const countdown = createRoot((stop) => {
      dispose = stop

      return useCountdown(seconds)
    })

    flush()

    vi.advanceTimersByTime(2000)
    flush()

    expect(countdown.remaining).toBe(3)

    setSeconds(10)
    flush()

    expect(countdown.remaining).toBe(10)
    expect(countdown.isActive).toBe(true)
  })

  it('never observes a stale remaining value when initialSeconds changes', () => {
    const [seconds, setSeconds] = createSignal(5)
    const observedRemaining: number[] = []

    const countdown = createRoot((stop) => {
      dispose = stop

      const instance = useCountdown(seconds)

      createEffect(
        () => {
          return instance.remaining
        },
        (remaining) => {
          observedRemaining.push(remaining)
        },
      )

      return instance
    })

    flush()

    vi.advanceTimersByTime(2000)
    flush()

    expect(countdown.remaining).toBe(3)

    const countBeforeChange = observedRemaining.length

    setSeconds(10)
    flush()

    const observedAfterChange = observedRemaining.slice(countBeforeChange)

    expect(observedAfterChange).toEqual([10])
  })

  it('stops counting when stop is called', () => {
    const countdown = createRoot((stop) => {
      dispose = stop

      return useCountdown(5)
    })

    flush()
    countdown.stop()
    flush()

    vi.advanceTimersByTime(3000)
    flush()

    expect(countdown.remaining).toBe(5)
  })
})

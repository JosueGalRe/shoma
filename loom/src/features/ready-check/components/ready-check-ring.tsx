import { Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import { createMemo, createUniqueId, untrack } from 'solid-js'

import { attrs, create, keyframes } from '@stylexjs/stylex'

import { READY_CHECK_SECONDS } from '../ready-check-utils'

interface ReadyCheckRingProps {
  children: JSX.Element
  // Changes as the countdown starts over
  clock: number
  // Since the match popped
  elapsedSeconds: number
  running: boolean
}

// The Figma's arc around "Match found" (309:60128): a mana-to-white band edged in white, from 3 o'clock clockwise. It
// Is the countdown, so its end draws back to 3 o'clock as the ready check runs out
export function ReadyCheckRing(props: ReadyCheckRingProps) {
  const gradientId = createUniqueId()
  // Read once a clock: the LCU's timer only moves each second, and the animation runs on its own from here
  const start = createMemo(() => {
    const { clock } = props

    return {
      clock,
      seconds: untrack(() => {
        return props.elapsedSeconds
      }),
    }
  })

  return (
    <span {...attrs(styles.ring)}>
      <Show when={start()} keyed>
        {(current) => {
          const timing = styles.timing(`${-current.seconds}s`, `${READY_CHECK_SECONDS}s`)

          return (
            <svg aria-hidden="true" viewBox={`0 0 ${box} ${box}`} {...attrs(styles.arcs)}>
              <defs>
                <linearGradient id={gradientId} x1="0" x2="0" y1="0.46" y2="0.65">
                  <stop offset="0" stop-color="#74a9b9" />

                  <stop offset="1" stop-color="#fff" />
                </linearGradient>
              </defs>

              <circle
                cx={box / 2}
                cy={box / 2}
                fill="none"
                pathLength={100}
                r={radius}
                stroke="#fff"
                stroke-width={band + 2}
                {...attrs(styles.arc, timing, !props.running && styles.paused)}
              />

              <circle
                cx={box / 2}
                cy={box / 2}
                fill="none"
                pathLength={100}
                r={radius}
                stroke={`url(#${gradientId})`}
                stroke-width={band}
                {...attrs(styles.arc, timing, !props.running && styles.paused)}
              />
            </svg>
          )
        }}
      </Show>

      {props.children}
    </span>
  )
}

// The Figma's 171px arc, 92.7% hollow, plus its 1px outside stroke
const box = 173
const band = 6.26
const radius = (171 - band) / 2

const drain = keyframes({
  from: { strokeDashoffset: 0 },
  to: { strokeDashoffset: 100 },
})

const styles = create({
  arc: {
    animationFillMode: 'forwards',
    animationName: drain,
    animationTimingFunction: 'linear',
    strokeDasharray: 100,
  },
  arcs: {
    inset: 0,
    position: 'absolute',
  },
  // Dialog presence waits for running child animations, including the rest of the countdown.
  paused: {
    animationPlayState: 'paused',
  },
  ring: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    height: box,
    // Beside the answers where the panel leaves it room (ready-check-overlay.tsx)
    insetBlock: { '@media (max-height: 440px) and (min-width: 600px)': 0, default: 'auto' },
    insetInlineStart: { '@media (max-height: 440px) and (min-width: 600px)': 16, default: 'auto' },
    justifyContent: 'center',
    marginBlock: { '@media (max-height: 440px) and (min-width: 600px)': 'auto', default: 0 },
    marginInline: { '@media (max-height: 440px) and (min-width: 600px)': 0, default: 'auto' },
    position: { '@media (max-height: 440px) and (min-width: 600px)': 'absolute', default: 'relative' },
    width: box,
  },
  // eslint-disable-next-line arrow-body-style
  timing: (delay: string, duration: string) => ({
    animationDelay: delay,
    animationDuration: duration,
  }),
})

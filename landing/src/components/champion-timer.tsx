import { createEffect, createSignal } from 'solid-js'

import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'

interface ChampionTimerProps {
  readonly locked: boolean
}

export function ChampionTimer(props: ChampionTimerProps) {
  const messages = useMessages()
  const [seconds, setSeconds] = createSignal(11)

  createEffect(
    () => {
      return props.locked
    },
    (locked) => {
      if (locked) {
        return undefined
      }

      const timer = setInterval(() => {
        setSeconds((current) => {
          return current > 1 ? current - 1 : 15
        })
      }, 1000)

      return () => {
        clearInterval(timer)
      }
    },
  )

  return (
    <div {...attrs(styles.header)}>
      <span {...attrs(text.heading2, styles.title)}>• {props.locked ? messages().loom.confirmed : messages().loom.pick} •</span>

      <div role="timer" {...attrs(styles.timer)}>
        <div {...attrs(styles.bar)}>
          <div {...attrs(styles.fill, styles.fraction(seconds() / 15))} />
        </div>

        <span {...attrs(text.marcellus33, styles.seconds)}>{seconds()}</span>
      </div>
    </div>
  )
}

const styles = create({
  bar: { borderColor: color.text, borderWidth: 1, height: 15, position: 'absolute', width: 294 },
  fill: {
    backgroundImage: color.timerPick,
    height: '100%',
    transformOrigin: 'left',
    transitionDuration: '1s',
    transitionProperty: 'transform',
    transitionTimingFunction: 'linear',
  },
  // eslint-disable-next-line arrow-body-style -- StyleX requires an expression for dynamic styles.
  fraction: (value: number) => ({ transform: `scaleX(${value})` }),
  header: { display: 'grid', gap: 8, marginBottom: 32, marginTop: 16 },
  seconds: {
    alignItems: 'center',
    backgroundColor: color.timerBackground,
    borderColor: color.text,
    borderRadius: 32,
    borderWidth: 1,
    display: 'flex',
    fontSize: '2.5rem',
    fontVariantNumeric: 'tabular-nums',
    height: 52,
    justifyContent: 'center',
    minWidth: 50,
    paddingInline: 6,
    position: 'relative',
  },
  timer: { alignItems: 'center', display: 'flex', justifyContent: 'center', position: 'relative' },
  title: { textAlign: 'center', textTransform: 'uppercase' },
})

import { createSignal, onSettled } from 'solid-js'

import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'

export function QueuePreview() {
  const messages = useMessages()
  const [seconds, setSeconds] = createSignal(0)

  onSettled(() => {
    const start = Date.now()
    const timer = setInterval(() => {
      setSeconds(Math.floor((Date.now() - start) / 1000))
    }, 1000)

    return () => {
      clearInterval(timer)
    }
  })

  return (
    <div role="timer" {...attrs(text.marcellus16, styles.clock)}>
      <img alt="" height={40} src="/preview/rift.webp" width={40} />

      <span>{messages().loom.finding}</span>

      <span {...attrs(text.marcellus33)}>
        {`${String(Math.floor(seconds() / 60)).padStart(2, '0')}:${String(seconds() % 60).padStart(2, '0')}`}
      </span>

      <span {...attrs(styles.estimate)}>{messages().loom.estimated}</span>
    </div>
  )
}

const styles = create({
  clock: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    fontVariantNumeric: 'tabular-nums',
    gap: 8,
    marginTop: 92,
    textTransform: 'uppercase',
  },
  estimate: { color: color.primary },
})

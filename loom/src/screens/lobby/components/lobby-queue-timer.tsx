import { Show } from '@solidjs/web'

import { FadeImage } from '@shoma/ui/fade-image'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'
import { formatMinutesSeconds } from '@/lib/format-time'

import type { LobbyQueueTimerProps } from './lobby-screen-types'

// Figma "Contador" (436:28407): the mode's icon, then the search's elapsed time and the client's estimate
export function LobbyQueueTimer(props: LobbyQueueTimerProps) {
  const { t } = useTranslation()

  return (
    <div role="timer" {...attrs(styles.root)}>
      <Show when={props.iconUrl}>
        {(iconUrl) => {
          return <FadeImage src={iconUrl()} style={styles.icon} />
        }}
      </Show>

      <span {...attrs(text.marcellus16, styles.label)}>{t('queue.findingMatch')}</span>

      <span {...attrs(text.marcellus33, styles.time)}>{formatMinutesSeconds(props.time)}</span>

      <Show when={props.estimatedTime}>
        {(estimatedTime) => {
          return (
            <span {...attrs(text.marcellus16, styles.label, styles.estimate)}>
              {t('queue.estimated', { time: formatMinutesSeconds(estimatedTime()) })}
            </span>
          )
        }}
      </Show>
    </div>
  )
}

const styles = create({
  estimate: {
    color: color.primary,
  },
  icon: {
    height: 40,
    objectFit: 'contain',
    width: 40,
  },
  label: {
    textTransform: 'uppercase',
  },
  root: {
    alignItems: 'center',
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: 24,
    // A label that wraps (Spanish's "Encontrando partida") stays centered too
    textAlign: 'center',
    // Readable over the banner's art
    textShadow: `0 1px 8px ${color.background}`,
  },
  time: {
    fontVariantNumeric: 'tabular-nums',
  },
})

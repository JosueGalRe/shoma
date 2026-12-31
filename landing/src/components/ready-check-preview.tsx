import { createUniqueId } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'

import type { PhoneScene } from './loom-phone-preview'

interface ReadyCheckPreviewProps {
  readonly onSceneChange: (scene: PhoneScene) => void
}

export function ReadyCheckPreview(props: ReadyCheckPreviewProps) {
  const messages = useMessages()
  const gradient = createUniqueId()

  // Keep the decision local: a portalled AlertDialog would lock the landing page and the other phone.
  return (
    <div {...attrs(styles.overlay)}>
      <div aria-label={messages().loom.found} role="group" {...attrs(styles.modal)}>
        <span aria-hidden="true" {...attrs(styles.corner, styles.topLeft)} />

        <span aria-hidden="true" {...attrs(styles.corner, styles.topRight)} />

        <span aria-hidden="true" {...attrs(styles.corner, styles.bottomLeft)} />

        <span aria-hidden="true" {...attrs(styles.corner, styles.bottomRight)} />

        <div {...attrs(text.marcellus16, styles.ring)}>
          <svg aria-hidden="true" viewBox="0 0 173 173" {...attrs(styles.arcs)}>
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0.46" y2="0.65">
                <stop offset="0" stop-color="#74a9b9" />

                <stop offset="1" stop-color="#fff" />
              </linearGradient>
            </defs>

            <circle
              cx={86.5}
              cy={86.5}
              fill="none"
              pathLength={100}
              r={82.37}
              stroke="#fff"
              stroke-width={8.26}
              {...attrs(styles.arc)}
            />

            <circle
              cx={86.5}
              cy={86.5}
              fill="none"
              pathLength={100}
              r={82.37}
              stroke={`url(#${gradient})`}
              stroke-width={6.26}
              {...attrs(styles.arc)}
            />
          </svg>

          <img alt="" height={40} src="/preview/rift.webp" width={40} />

          <span {...attrs(styles.found)}>{messages().loom.found}</span>
        </div>

        <div {...attrs(text.marcellus11, styles.details)}>
          <span>{messages().loom.map}</span>

          <span aria-hidden="true" {...attrs(styles.dot)} />

          <span>{messages().loom.ranked}</span>

          <span aria-hidden="true" {...attrs(styles.dot)} />

          <span>5vs5</span>
        </div>

        <Button
          onClick={() => {
            props.onSceneChange('champ-select')
          }}
        >
          {messages().loom.accept}
        </Button>

        <Button
          variant="secondary"
          onClick={() => {
            props.onSceneChange('lobby')
          }}
        >
          {messages().loom.decline}
        </Button>
      </div>
    </div>
  )
}

const drain = keyframes({
  from: { strokeDashoffset: 0 },
  to: { strokeDashoffset: 100 },
})

const styles = create({
  arc: {
    animationDelay: '-1.3s',
    animationDuration: '10.733s',
    animationIterationCount: 'infinite',
    animationName: drain,
    animationPlayState: { '@media (prefers-reduced-motion: reduce)': 'paused', default: 'running' },
    animationTimingFunction: 'linear',
    strokeDasharray: 100,
    strokeDashoffset: 12,
  },
  arcs: { inset: 0, position: 'absolute' },
  bottomLeft: { borderBottomWidth: 2, borderLeftWidth: 2, bottom: 8, height: 48, left: 8 },
  bottomRight: { borderBottomWidth: 2, borderRightWidth: 2, bottom: 8, height: 48, right: 8 },
  corner: { borderColor: color.text, pointerEvents: 'none', position: 'absolute', width: 36 },
  details: {
    alignItems: 'center',
    display: 'flex',
    gap: 6,
    justifyContent: 'center',
    letterSpacing: '0.03em',
    textAlign: 'center',
  },
  dot: { backgroundColor: 'currentColor', borderRadius: '50%', height: 4, width: 4 },
  found: { maxWidth: 144, textAlign: 'center', textWrap: 'balance' },
  modal: {
    backgroundImage: `linear-gradient(rgb(45 81 92 / 70%), rgb(5 16 25 / 70%) 69%),
      linear-gradient(rgb(255 255 255 / 25%), rgb(255 255 255 / 25%)), url("/preview/ready-check.webp")`,
    backgroundPosition: 'center',
    backgroundSize: 'cover',
    borderImageSlice: 1,
    borderImageSource: `linear-gradient(${color.focusRing}, #36c8f3)`,
    borderWidth: 2,
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingBottom: 24,
    paddingInline: 16,
    paddingTop: 16,
    position: 'relative',
    textTransform: 'uppercase',
    width: 356,
  },
  overlay: {
    alignItems: 'center',
    backgroundColor: color.overlay,
    display: 'flex',
    inset: 0,
    justifyContent: 'center',
    position: 'absolute',
    zIndex: 2,
  },
  ring: {
    alignItems: 'center',
    alignSelf: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    height: 173,
    justifyContent: 'center',
    position: 'relative',
    width: 173,
  },
  topLeft: { borderLeftWidth: 2, borderTopWidth: 2, height: 28, left: 8, top: 8 },
  topRight: { borderRightWidth: 2, borderTopWidth: 2, height: 28, right: 8, top: 8 },
})

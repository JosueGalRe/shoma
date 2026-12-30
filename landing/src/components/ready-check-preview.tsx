import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { BracketFrame } from './bracket-frame'

import type { PhoneScene } from './loom-phone-preview'

interface ReadyCheckPreviewProps {
  readonly onSceneChange: (scene: PhoneScene) => void
}

export function ReadyCheckPreview(props: ReadyCheckPreviewProps) {
  return (
    <BracketFrame style={styles.modal}>
      <div {...attrs(styles.ring)}>
        <svg aria-hidden="true" height={116} viewBox="0 0 116 116" width={116}>
          <circle cx={58} cy={58} fill="none" r={50} stroke="rgb(201 222 228 / 20%)" stroke-width={4} />

          <circle
            cx={58}
            cy={58}
            fill="none"
            r={50}
            stroke="currentColor"
            stroke-dasharray="244 314"
            stroke-linecap="round"
            stroke-width={4}
            transform="rotate(-90 58 58)"
          />
        </svg>

        <div {...attrs(styles.ringInner)}>
          <Icon name="dashboard" size={18} style={styles.icon} />

          <span>Match found</span>
        </div>
      </div>

      <span {...attrs(styles.meta)}>Summoner’s Rift · Ranked Solo/Duo · 5v5</span>

      <div {...attrs(styles.buttons)}>
        <Button
          style={styles.button}
          onClick={() => {
            props.onSceneChange('champ-select')
          }}
        >
          Accept
        </Button>

        <Button
          style={styles.button}
          variant="secondary"
          onClick={() => {
            props.onSceneChange('lobby')
          }}
        >
          Decline
        </Button>
      </div>
    </BracketFrame>
  )
}

const styles = create({
  button: { minHeight: 42, width: '100%' },
  buttons: { display: 'flex', flexDirection: 'column', gap: 8, width: '100%' },
  icon: { color: '#dcc99a' },
  meta: { color: '#d4e4e9', letterSpacing: '0.1em', textAlign: 'center' },
  modal: {
    alignItems: 'center',
    backgroundImage: 'linear-gradient(180deg, rgb(45 81 92 / 78%), rgb(5 16 25 / 92%) 72%)',
    borderImageSource: `linear-gradient(${color.focusRing}, #36c8f3)`,
    borderWidth: 1.5,
    display: 'flex',
    flexDirection: 'column',
    fontFamily: font.display,
    fontSize: '0.625rem',
    gap: 14,
    paddingBlock: 18,
    paddingInline: 16,
    textTransform: 'uppercase',
    width: '100%',
  },
  ring: { position: 'relative' },
  ringInner: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    inset: 0,
    justifyContent: 'center',
    letterSpacing: '0.08em',
    position: 'absolute',
  },
})

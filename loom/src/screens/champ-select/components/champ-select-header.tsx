import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { ChatButton } from '@/components/layout/chat-button'
import { useTranslation } from '@/i18n'

import type { ChampSelectHeaderProps } from './champ-select-screen-types'

// Figma "PICK YOUR CHAMPION" and "Counter": the turn's title between dots, then the seconds left over a bar that empties
// With them, orange in bans and mana in picks. Not in the Figma: the chat button beside the bar, where the top bar's was,
// So the grid takes that row's room
export function ChampSelectHeader(props: ChampSelectHeaderProps) {
  const { t } = useTranslation()
  const fraction = () => {
    return props.secondsTotal > 0 ? Math.min(1, props.secondsLeft / props.secondsTotal) : 0
  }

  return (
    <div {...attrs(styles.root)}>
      <h1 {...attrs(text.heading2, styles.title)}>
        <span {...attrs(styles.label)}>{props.title}</span>
      </h1>

      <div aria-label={t('champSelect.timeLeft')} role="timer" {...attrs(styles.counter)}>
        <div {...attrs(styles.bar)}>
          <div {...attrs(styles.fill, fills[props.tone], styles.fraction(fraction()))} />
        </div>

        <span {...attrs(styles.seconds)}>{props.secondsLeft}</span>

        <div {...attrs(styles.chat)}>
          <ChatButton />
        </div>
      </div>
    </div>
  )
}

const DOT = {
  backgroundImage: 'radial-gradient(closest-side, currentColor 85%, transparent)',
  backgroundRepeat: 'no-repeat',
  backgroundSize: '4px 4px',
  content: '"\u00A0\u00A0"',
} as const

const styles = create({
  // Figma: 292 by 13 with a 1px white edge, centered behind the seconds. Narrower on phones, so the chat button fits at
  // Its end with the same room at its start
  bar: {
    borderColor: color.text,
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    height: 13,
    left: '50%',
    overflow: 'hidden',
    position: 'absolute',
    top: '50%',
    transform: 'translate(-50%, -50%)',
    width: 'min(292px, calc(100% - 96px))',
  },
  chat: {
    display: 'flex',
    position: 'absolute',
    right: 0,
    top: '50%',
    transform: 'translateY(-50%)',
  },
  counter: {
    display: 'flex',
    height: 52,
    justifyContent: 'center',
    position: 'relative',
  },
  fill: {
    height: '100%',
    transformOrigin: 'left',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '1s' },
    transitionProperty: 'transform',
    transitionTimingFunction: 'linear',
    width: '100%',
  },
  // eslint-disable-next-line arrow-body-style -- StyleX only compiles dynamic styles written as (x) => ({ ... })
  fraction: (value: number) => ({ transform: `scaleX(${value})` }),
  // The dots: drawn behind no-break spaces, so each stays on the line of the word beside it when the title wraps
  label: {
    '::after': { ...DOT, backgroundPosition: 'right center' },
    '::before': { ...DOT, backgroundPosition: 'left center' },
    textWrap: 'balance',
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    gap: 8,
    paddingBlockStart: 16,
    paddingInline: 24,
  },
  // Figma "Timer Container": Marcellus 40 in a navy pill with a white edge
  seconds: {
    alignItems: 'center',
    backgroundColor: color.timerBackground,
    borderColor: color.text,
    borderRadius: 32,
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    color: color.text,
    display: 'flex',
    fontFamily: font.display,
    fontSize: '2.5rem',
    fontVariantNumeric: 'tabular-nums',
    height: 52,
    justifyContent: 'center',
    letterSpacing: '0.06em',
    minWidth: 50,
    paddingInline: 8,
    position: 'relative',
  },
  // Two lines tall whatever the turn says, since some titles wrap ("Waiting for other players") and the screen under it
  // Would jump each time the turn changes
  title: {
    alignItems: 'center',
    color: color.text,
    display: 'flex',
    justifyContent: 'center',
    margin: 0,
    minHeight: '2.4em',
    textAlign: 'center',
    textTransform: 'uppercase',
  },
})

const fills = create({
  ban: { backgroundImage: color.timerBan },
  pick: { backgroundImage: color.timerPick },
})

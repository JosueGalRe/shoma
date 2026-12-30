import { For } from '@solidjs/web'
import { createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { SIM_CHAMPIONS } from '../landing-data'

interface ChampionPreviewProps {
  readonly initialChampion: string
}

export function ChampionPreview(props: ChampionPreviewProps) {
  const [selection, setSelection] = createSignal<string>()
  const [locked, setLocked] = createSignal(false)
  const champion = () => {
    return selection() ?? props.initialChampion
  }

  return (
    <>
      <div {...attrs(styles.topBar)}>
        <span>{locked() ? 'Champion locked' : 'Choose your champion'}</span>

        <span {...attrs(styles.timer)}>{locked() ? 'Ready' : '24s'}</span>
      </div>

      <div aria-hidden="true" {...attrs(styles.track)} />

      <div {...attrs(styles.grid)}>
        <For each={SIM_CHAMPIONS}>
          {(item) => {
            const active = () => {
              return champion() === item.name
            }

            return (
              <button
                aria-pressed={active() ? 'true' : 'false'}
                type="button"
                {...attrs(styles.card, active() && styles.selected)}
                onClick={() => {
                  setSelection(item.name)
                  setLocked(false)
                }}
              >
                <Icon name="champion" size={18} style={active() ? styles.activeIcon : styles.icon} />

                <span {...attrs(styles.name)}>{item.name}</span>

                <span {...attrs(styles.role)}>{item.lane}</span>
              </button>
            )
          }}
        </For>
      </div>

      <div {...attrs(styles.loadout)}>
        <span {...attrs(styles.item)}>
          <Icon name="rune" size={14} />

          <span>Electrocute</span>
        </span>

        <span {...attrs(styles.item)}>
          <Icon name="spell" size={14} />

          <span>Flash · Ignite</span>
        </span>
      </div>

      <Button
        disabled={locked()}
        style={styles.lock}
        onClick={() => {
          setLocked(true)
        }}
      >
        {locked() ? `Locked · ${champion()}` : `Lock in ${champion()}`}
      </Button>
    </>
  )
}

const styles = create({
  activeIcon: { color: '#dcc99a' },
  card: {
    alignItems: 'flex-start',
    backgroundColor: { ':hover': 'rgb(81 148 167 / 14%)', default: 'rgb(9 15 21 / 82%)' },
    borderColor: color.border,
    borderStyle: 'solid',
    borderWidth: 1,
    color: color.text,
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 12,
    textAlign: 'left',
    transitionDuration: '150ms',
    transitionProperty: 'background-color, border-color',
  },
  grid: { display: 'grid', gap: 8, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  icon: { color: color.textLabel },
  item: {
    alignItems: 'center',
    color: color.textAction,
    display: 'inline-flex',
    fontFamily: font.display,
    fontSize: '0.6875rem',
    gap: 6,
    letterSpacing: '0.06em',
    textTransform: 'uppercase',
  },
  loadout: {
    backgroundColor: 'rgb(9 15 21 / 85%)',
    borderColor: 'rgb(58 105 119 / 60%)',
    borderStyle: 'solid',
    borderWidth: 1,
    display: 'flex',
    flexWrap: 'wrap',
    gap: 4,
    justifyContent: 'space-between',
    paddingBlock: 8,
    paddingInline: 12,
  },
  lock: { marginTop: 'auto', minHeight: 42, width: '100%' },
  name: { fontFamily: font.display, fontSize: '0.875rem', letterSpacing: '0.06em', textTransform: 'uppercase' },
  role: { color: '#c0d3dc', fontFamily: font.body, fontSize: '0.75rem' },
  selected: {
    backgroundColor: 'rgb(45 81 92 / 65%)',
    borderColor: color.tileBorder,
    boxShadow: 'inset 0 0 18px rgb(205 118 188 / 18%)',
  },
  timer: {
    backgroundColor: color.timerBackground,
    borderColor: color.border,
    borderStyle: 'solid',
    borderWidth: 1,
    color: color.textAction,
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
    letterSpacing: '0.08em',
    paddingBlock: 3,
    paddingInline: 8,
  },
  topBar: {
    alignItems: 'center',
    display: 'flex',
    fontFamily: font.display,
    fontSize: '0.75rem',
    gap: 4,
    justifyContent: 'space-between',
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
  },
  track: {
    '::before': { backgroundImage: color.timerPick, content: '""', display: 'block', height: '100%', width: '68%' },
    backgroundColor: color.timerBackground,
    height: 4,
  },
})

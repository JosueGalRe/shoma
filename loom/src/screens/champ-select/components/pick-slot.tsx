import { Show } from '@solidjs/web'

import { EmptySlot } from '@shoma/ui/empty-slot'
import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import type { ChampSelectTab } from './champ-select-screen-types'
import type { IconName } from '@shoma/ui/icon'
import type { StyleXStyles } from '@stylexjs/stylex'

interface PickSlotProps {
  emptyVariant?: 'champion' | 'friend'
  icon: IconName
  // Undefined with nothing picked, '' for what has no art to show
  image: string | undefined
  isPickingCards: boolean
  isStarting: boolean
  label: string
  onOpenTab: (tab: ChampSelectTab) => void
  style: StyleXStyles
  tab: ChampSelectTab
}

export function PickSlot(props: PickSlotProps) {
  function open() {
    props.onOpenTab(props.tab)
  }

  return (
    <Show when={!props.isPickingCards || props.tab === 'champion'}>
      <Show
        when={props.image !== undefined}
        fallback={
          <EmptySlot
            aria-label={props.label}
            disabled={props.isStarting}
            icon={<Icon name={props.icon} />}
            style={props.style}
            variant={props.emptyVariant}
            onClick={open}
          />
        }
      >
        <button
          aria-label={props.label}
          disabled={props.isStarting}
          type="button"
          {...attrs(styles.filled, props.style)}
          onClick={open}
        >
          <Show when={props.image && props.image !== '' ? props.image : undefined} fallback={<Icon name={props.icon} />}>
            {(src) => {
              return (
                <FadeImage
                  fallback={props.tab === 'emote' ? <Icon name={props.icon} /> : undefined}
                  src={src()}
                  style={styles.image}
                />
              )
            }}
          </Show>
        </button>
      </Show>
    </Show>
  )
}

const styles = create({
  filled: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    backgroundColor: color.background,
    borderColor: color.accent,
    borderStyle: 'solid',
    borderWidth: 2,
    boxSizing: 'border-box',
    color: color.icon,
    cursor: { ':disabled': 'default', default: 'pointer' },
    display: 'flex',
    justifyContent: 'center',
    opacity: { ':disabled': 0.4, default: 1 },
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { ':focus-visible': 'solid', default: 'none' },
    outlineWidth: 2,
    padding: 0,
    position: 'relative',
    touchAction: 'manipulation',
  },
  image: {
    display: 'block',
    height: '100%',
    objectFit: 'cover',
    width: '100%',
  },
})

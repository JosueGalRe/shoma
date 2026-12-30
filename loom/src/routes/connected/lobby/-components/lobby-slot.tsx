import { Show } from '@solidjs/web'

import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import type { LobbySlotProps } from './lobby-screen-types'

// Figma "Champion Slot": dotted with its icon while empty, the shimmer edge around its pick (an icon or art) once set
export function LobbySlot(props: LobbySlotProps) {
  const size = () => {
    return props.size ?? 'large'
  }

  return (
    <span aria-hidden="true" {...attrs(styles.slot, sizes[size()], props.picked && styles.picked, props.style)}>
      <Show when={props.image}>
        {(image) => {
          return <FadeImage src={image()} style={styles.image} />
        }}
      </Show>

      <Show when={!props.image ? props.icon : undefined}>
        {(icon) => {
          return <Icon name={icon()} size={size() === 'large' ? 32 : 20} />
        }}
      </Show>
    </span>
  )
}

const styles = create({
  image: {
    height: '100%',
    objectFit: 'cover',
    width: '100%',
  },
  picked: {
    borderColor: color.accent,
    borderStyle: 'solid',
    color: color.primary,
  },
  slot: {
    alignItems: 'center',
    borderColor: color.primary,
    borderStyle: 'dotted',
    borderWidth: 2,
    boxSizing: 'border-box',
    color: color.icon,
    display: 'flex',
    justifyContent: 'center',
    overflow: 'hidden',
    transitionDuration: '150ms',
    transitionProperty: 'border-color, color',
  },
})

const sizes = create({
  large: { height: 80, width: 80 },
  small: { height: 38, width: 38 },
})

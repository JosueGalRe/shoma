import { For, Show } from '@solidjs/web'

import { FadeImage } from '@shoma/ui/fade-image'
import { attrs, create } from '@stylexjs/stylex'

import { RUNE_PATHS } from './rune-paths'

export interface RunePathIconProps {
  iconUrl: string
  styleId: number
}

// A rune path's emblem from its vector in the path's color, sharp at any size.
// A path without one keeps game data's icon
export function RunePathIcon(props: RunePathIconProps) {
  const path = () => {
    return RUNE_PATHS[props.styleId]
  }

  return (
    <Show when={path()} fallback={<FadeImage src={props.iconUrl} style={styles.fallback} />}>
      {(currentPath) => {
        return (
          <svg aria-hidden="true" fill={currentPath().color} viewBox="0 0 24 30" {...attrs(styles.icon)}>
            <For each={currentPath().icon}>
              {(d) => {
                return <path d={d} />
              }}
            </For>
          </svg>
        )
      }}
    </Show>
  )
}

const styles = create({
  fallback: {
    borderRadius: '50%',
    height: '100%',
    objectFit: 'cover',
    width: '100%',
  },
  // The emblem's 24x30 box, about as big in its circle as the client's PNG
  icon: {
    aspectRatio: '24 / 30',
    height: '84%',
  },
})

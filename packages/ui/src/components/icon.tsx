import { For } from '@solidjs/web'

import { attrs, create } from '@stylexjs/stylex'

import { icons } from '../icon-paths'
import { color } from '../tokens/color.stylex'

import type { IconName, IconPaths } from '../icon-paths'
import type { StyleXStyles } from '@stylexjs/stylex'

export type { IconName }

export interface IconProps {
  name: IconName
  // The screens use 14 to 41
  size?: number
  style?: StyleXStyles
}

// Figma "Icons" (UI KIT), drawn in currentColor. Decorative: the control that holds it carries the label.
export function Icon(props: IconProps) {
  const paths = (): IconPaths => {
    return icons[props.name]
  }
  const size = () => {
    return props.size ?? 24
  }

  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      height={size()}
      viewBox="0 0 24 24"
      width={size()}
      {...attrs(styles.base, props.style)}
    >
      <For each={paths().main}>
        {(d) => {
          return <path d={d} />
        }}
      </For>

      <For each={paths().muted ?? []}>
        {(d) => {
          return <path d={d} {...attrs(styles.muted)} />
        }}
      </For>
    </svg>
  )
}

const styles = create({
  base: {
    flexShrink: 0,
  },
  muted: {
    fill: color.iconMuted,
  },
})

import type { JSX } from '@solidjs/web'
import { Show } from 'solid-js'
import type { Component, ParentProps } from 'solid-js'

import { attrs, create } from '@stylexjs/stylex'

import { Icon } from './components/icon'
import { color } from './tokens/color.stylex'
import { font } from './tokens/font.stylex'

type SlotComponent = Component<ParentProps<{ class?: string; style?: JSX.CSSProperties | string }>>

export interface FieldMessageProps {
  Description: SlotComponent
  Error: SlotComponent
  description?: string
  error?: string
}

// Helper text under a field (Figma "Helper Text"): the error replaces the description, in red with an icon
export function FieldMessage(props: FieldMessageProps) {
  return (
    <>
      <Show when={props.error}>
        {(error) => {
          return (
            <props.Error {...attrs(styles.message, styles.error)}>
              <Icon name="error" size={16} style={styles.icon} />

              {error()}
            </props.Error>
          )
        }}
      </Show>

      <Show when={!props.error && props.description ? props.description : undefined}>
        {(description) => {
          return <props.Description {...attrs(styles.message)}>{description()}</props.Description>
        }}
      </Show>
    </>
  )
}

const styles = create({
  error: {
    color: color.danger,
  },
  icon: {
    marginBlock: 1,
  },
  // Marcellus 12px, 5% tracking: used only here, so not one of the Figma text styles
  message: {
    alignItems: 'flex-start',
    color: color.textMuted,
    display: 'flex',
    fontFamily: font.display,
    fontSize: '0.75rem',
    gap: 4,
    letterSpacing: '0.05em',
    lineHeight: 1.5,
    margin: 0,
  },
})

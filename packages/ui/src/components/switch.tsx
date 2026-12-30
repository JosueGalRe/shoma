import type { JSX } from '@solidjs/web'
import { omit } from 'solid-js'

import { Switch as BaseSwitch } from '@kobalte/core/switch'
import { attrs, create, defaultMarker, when } from '@stylexjs/stylex'

import { color } from '../tokens/color.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface SwitchProps {
  // No visible label of its own: the screens show the state as text beside it ("OPEN PARTY")
  'aria-label': string
  checked?: boolean
  defaultChecked?: boolean
  disabled?: boolean
  // Drawn inside the thumb, like the Figma's group icon on the party switch
  icon?: JSX.Element
  id?: string
  name?: string
  onCheckedChange?: (checked: boolean) => void
  required?: boolean
  style?: StyleXStyles
  value?: string
}

// Figma "Switch" (the "Active" states the screens use): grey track when off, shimmer-900 when on, white thumb
export function Switch(props: SwitchProps) {
  const rest = omit(props, 'aria-label', 'disabled', 'icon', 'onCheckedChange', 'style')

  return (
    <BaseSwitch
      {...rest}
      disabled={props.disabled ?? false}
      onChange={props.onCheckedChange}
      {...attrs(styles.root, props.style)}
    >
      <BaseSwitch.Input aria-label={props['aria-label']} {...attrs(defaultMarker(), styles.input)} />

      <BaseSwitch.Control {...attrs(styles.track)}>
        <BaseSwitch.Thumb {...attrs(styles.thumb)}>{props.icon}</BaseSwitch.Thumb>
      </BaseSwitch.Control>
    </BaseSwitch>
  )
}

const styles = create({
  input: {
    height: 1,
    margin: 0,
    opacity: 0,
    position: 'absolute',
    width: 1,
  },
  root: {
    display: 'inline-flex',
    flexShrink: 0,
    position: 'relative',
  },
  thumb: {
    alignItems: 'center',
    backgroundColor: {
      ':is([data-checked][data-disabled])': color.trackOnDisabled,
      ':is([data-disabled])': color.textDisabled,
      default: color.text,
    },
    borderRadius: '50%',
    color: color.iconOnLight,
    display: 'flex',
    height: 20,
    justifyContent: 'center',
    // 53px track - 2 x 3px inset - 1px border each side - 20px thumb
    transform: { ':is([data-checked])': 'translateX(25px)', default: 'translateX(0)' },
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '150ms' },
    transitionProperty: 'transform, background-color',
    transitionTimingFunction: 'ease-out',
    width: 20,
  },
  track: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    backgroundColor: {
      ':is([data-checked])': color.trackOn,
      ':is([data-disabled])': color.trackOffDisabled,
      default: color.trackOff,
    },
    borderColor: {
      ':is([data-checked][data-disabled])': color.trackOnDisabled,
      ':is([data-disabled])': color.border,
      default: color.text,
    },
    borderRadius: 999,
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    cursor: { ':is([data-disabled])': 'default', default: 'pointer' },
    display: 'flex',
    flexShrink: 0,
    height: 28,
    margin: 0,
    outlineColor: color.focusRing,
    outlineOffset: 2,
    outlineStyle: { default: 'none', [when.siblingBefore(':focus-visible')]: 'solid' },
    outlineWidth: 2,
    paddingInline: 3,
    transitionDuration: '150ms',
    transitionProperty: 'background-color, border-color',
    transitionTimingFunction: 'ease-out',
    width: 53,
  },
})

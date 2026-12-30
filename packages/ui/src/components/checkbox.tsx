import type { JSX } from '@solidjs/web'
import { omit } from 'solid-js'

import { Checkbox as BaseCheckbox } from '@kobalte/core/checkbox'
import { attrs, create, defaultMarker, when } from '@stylexjs/stylex'

import { text } from '../text'
import { color } from '../tokens/color.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface CheckboxProps {
  checked?: boolean
  defaultChecked?: boolean
  disabled?: boolean
  id?: string
  indeterminate?: boolean
  // Text, or richer content such as an Avatar with its status line; the whole row toggles
  label: JSX.Element
  name?: string
  onCheckedChange?: (checked: boolean) => void
  required?: boolean
  // Overrides the label row's text style
  style?: StyleXStyles
  value?: string
}

// Figma "Checkbox": an 18px shimmer-400 outline, with a check when selected, beside a Body 1 label
export function Checkbox(props: CheckboxProps) {
  const rest = omit(props, 'label', 'onCheckedChange', 'style')

  return (
    <BaseCheckbox {...rest} onChange={props.onCheckedChange} {...attrs(text.body1, styles.row, props.style)}>
      <BaseCheckbox.Input {...attrs(defaultMarker(), styles.input)} />

      <BaseCheckbox.Control {...attrs(styles.control)}>
        <BaseCheckbox.Indicator {...attrs(styles.indicator)}>
          <svg
            aria-hidden="true"
            fill="none"
            height={14}
            stroke="currentColor"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width={3}
            viewBox="0 0 24 24"
            width={14}
          >
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </BaseCheckbox.Indicator>
      </BaseCheckbox.Control>

      <BaseCheckbox.Label {...attrs(styles.label)}>{props.label}</BaseCheckbox.Label>
    </BaseCheckbox>
  )
}

const styles = create({
  control: {
    '::before': {
      borderColor: { ':is([data-disabled])': color.textDisabled, default: color.control },
      borderStyle: 'solid',
      borderWidth: 2,
      boxSizing: 'border-box',
      content: '""',
      height: 18,
      position: 'absolute',
      width: 18,
    },
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
    color: { ':is([data-disabled])': color.textDisabled, default: color.control },
    cursor: 'inherit',
    display: 'flex',
    flexShrink: 0,
    height: 32,
    justifyContent: 'center',
    margin: 0,
    outlineColor: color.focusRing,
    outlineOffset: 0,
    outlineStyle: { default: 'none', [when.siblingBefore(':focus-visible')]: 'solid' },
    outlineWidth: 2,
    padding: 0,
    position: 'relative',
    width: 32,
  },
  indicator: {
    display: 'flex',
  },
  input: {
    height: 1,
    margin: 0,
    opacity: 0,
    position: 'absolute',
    width: 1,
  },
  label: {
    cursor: 'inherit',
  },
  row: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    color: { ':is([data-disabled])': color.textDisabled, default: color.text },
    cursor: { ':is([data-disabled])': 'default', default: 'pointer' },
    display: 'flex',
    gap: 12,
    position: 'relative',
    userSelect: 'none',
  },
})

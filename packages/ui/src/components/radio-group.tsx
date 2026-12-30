import type { JSX } from '@solidjs/web'
import { omit } from 'solid-js'

import { RadioGroup as BaseRadioGroup } from '@kobalte/core/radio-group'
import { attrs, create, defaultMarker, when } from '@stylexjs/stylex'

import { text } from '../text'
import { color } from '../tokens/color.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface RadioGroupProps {
  'aria-label'?: string
  'aria-labelledby'?: string
  children: JSX.Element
  defaultValue?: string
  disabled?: boolean
  name?: string
  onValueChange?: (value: string) => void
  orientation?: 'horizontal' | 'vertical'
  required?: boolean
  style?: StyleXStyles
  value?: string
}

export function RadioGroup(props: RadioGroupProps) {
  const rest = omit(props, 'onValueChange', 'style')

  return <BaseRadioGroup {...rest} onChange={props.onValueChange} {...attrs(styles.group, props.style)} />
}

export interface RadioProps {
  disabled?: boolean
  label: string
  // Overrides the label row, e.g. the uppercase Marcellus labels of the custom game screen
  style?: StyleXStyles
  value: string
}

// Figma "Radio Button": a shimmer-400 diamond, filled with a shimmer-50 one when selected, beside a Body 1 label
export function Radio(props: RadioProps) {
  return (
    <BaseRadioGroup.Item disabled={props.disabled} value={props.value} {...attrs(text.body1, styles.row, props.style)}>
      <BaseRadioGroup.ItemInput {...attrs(defaultMarker(), styles.input)} />

      <BaseRadioGroup.ItemControl {...attrs(styles.control)}>
        <BaseRadioGroup.ItemIndicator {...attrs(styles.mark)} />
      </BaseRadioGroup.ItemControl>

      <BaseRadioGroup.ItemLabel {...attrs(styles.label)}>{props.label}</BaseRadioGroup.ItemLabel>
    </BaseRadioGroup.Item>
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
      height: 20,
      position: 'absolute',
      transform: 'rotate(45deg)',
      width: 20,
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
    // Scrolled to by its focus, its ring shows whole
    scrollMargin: 8,
    width: 32,
  },
  group: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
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
  mark: {
    backgroundColor: color.controlMark,
    height: 10,
    transform: 'rotate(45deg)',
    width: 10,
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

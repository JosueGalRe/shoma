import { For, Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { OTPField, useOTPFieldContext } from '@kobalte/core/otp-field'
import { attrs, create } from '@stylexjs/stylex'

import { FieldMessage } from '../field-message'
import { text } from '../text'
import { color } from '../tokens/color.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

// Names the field from a visible <label>, or points at the screen's own text when there is none
type OtpFieldLabelProps = { 'aria-labelledby'?: never; label: string } | { 'aria-labelledby': string; label?: never }

export type OtpFieldProps = OtpFieldLabelProps & {
  autoComplete?: string
  defaultValue?: string
  description?: string
  disabled?: boolean
  error?: string
  length: number
  name?: string
  onValueChange?: (value: string) => void
  onValueComplete?: (value: string) => void
  onValueInvalid?: () => void
  style?: StyleXStyles
  value?: string
}

const DIGIT_PATTERN = /^[0-9]*$/

function OtpSlots(props: { disabled: boolean; length: number }) {
  const context = useOTPFieldContext()
  const indices = createMemo(() => {
    return Array.from({ length: props.length }, (_, index) => {
      return index
    })
  })

  return (
    <For each={indices()}>
      {(index) => {
        const char = () => {
          return context.value()[index]
        }
        const isActive = () => {
          return !props.disabled && context.isFocused() && context.activeSlots().includes(index)
        }

        return (
          <span
            aria-hidden="true"
            {...attrs(
              text.marcellus28,
              styles.slot,
              isActive() && styles.slotFocused,
              char() === undefined && styles.slotPlaceholder,
              props.disabled && styles.slotDisabled,
            )}
          >
            {char() ?? '0'}
          </span>
        )
      }}
    </For>
  )
}

// Figma "Segmented Input": one 48x64 box per character, 8px apart, with the Text Field's helper and error text
export function OtpField(props: OtpFieldProps) {
  const disabled = () => {
    return props.disabled ?? false
  }

  function handleChange(next: string) {
    if (!DIGIT_PATTERN.test(next)) {
      props.onValueInvalid?.()

      return
    }

    props.onValueChange?.(next)

    if (next.length === props.length) {
      props.onValueComplete?.(next)
    }
  }

  function handleBeforeInput(event: InputEvent) {
    if (event.data !== null && !DIGIT_PATTERN.test(event.data)) {
      event.preventDefault()
      props.onValueInvalid?.()
    }
  }

  return (
    <OTPField
      defaultValue={props.defaultValue}
      disabled={disabled()}
      maxLength={props.length}
      name={props.name}
      validationState={props.error ? 'invalid' : 'valid'}
      value={props.value}
      onChange={handleChange}
      {...attrs(styles.root, props.style)}
    >
      <Show when={props.label}>
        {(label) => {
          return <OTPField.Label {...attrs(text.marcellus13, styles.label)}>{label()}</OTPField.Label>
        }}
      </Show>

      <div {...attrs(styles.slots)}>
        <OTPField.Input
          aria-labelledby={props['aria-labelledby']}
          autocomplete={props.autoComplete ?? 'one-time-code'}
          inputmode="numeric"
          pattern="[0-9]*"
          onBeforeInput={handleBeforeInput}
          {...attrs(styles.input)}
        />

        <OtpSlots disabled={disabled()} length={props.length} />
      </div>

      <FieldMessage
        Description={OTPField.Description}
        Error={OTPField.ErrorMessage}
        description={props.description}
        error={props.error}
      />
    </OTPField>
  )
}

const styles = create({
  input: {
    inset: 0,
    opacity: 0,
    position: 'absolute',
  },
  label: {
    color: color.textLabel,
    textTransform: 'uppercase',
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  slot: {
    alignItems: 'center',
    backgroundColor: color.fieldBackground,
    borderColor: color.border,
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    color: color.text,
    display: 'inline-flex',
    height: 64,
    justifyContent: 'center',
    margin: 0,
    padding: 0,
    pointerEvents: 'none',
    textAlign: 'center',
    transitionDuration: '150ms',
    transitionProperty: 'border-color',
    transitionTimingFunction: 'ease-out',
    userSelect: 'none',
    width: 48,
  },
  slotDisabled: {
    color: color.textDisabled,
  },
  slotFocused: {
    borderColor: color.focusRing,
  },
  slotPlaceholder: {
    color: color.textMuted,
  },
  slots: {
    display: 'inline-flex',
    gap: 8,
    position: 'relative',
    width: 'fit-content',
  },
})

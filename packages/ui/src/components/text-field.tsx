import { Show } from '@solidjs/web'
import type { ComponentProps, JSX } from '@solidjs/web'
import { omit } from 'solid-js'

import { TextField as BaseTextField } from '@kobalte/core/text-field'
import { attrs, create } from '@stylexjs/stylex'

import { FieldMessage } from '../field-message'
import { text } from '../text'
import { color } from '../tokens/color.stylex'

import { Icon } from './icon'
import { IconButton } from './icon-button'

import type { StyleXStyles } from '@stylexjs/stylex'

// A visible label, or an aria-label when the screen shows none (search fields)
type TextFieldLabelProps = { 'aria-label'?: never; label: string } | { 'aria-label': string; label?: never }

export type TextFieldProps = Omit<
  ComponentProps<typeof BaseTextField.Input>,
  'aria-label' | 'class' | 'classList' | 'disabled' | 'name' | 'onChange' | 'readonly' | 'required' | 'style' | 'value'
> &
  TextFieldLabelProps & {
    // Shows the clear button while there is text; it needs its own accessible name
    clearLabel?: string
    description?: string
    disabled?: boolean
    error?: string
    name?: string
    onValueChange: (value: string) => void
    readOnly?: boolean
    required?: boolean
    // Inside the box before the text, e.g. a small IconButton
    start?: JSX.Element
    style?: StyleXStyles
    value: string
  }

// Figma "Text Field" (UI KIT): label, 48px box, helper or error text. Errors only recolor the helper text, as in Figma.
export function TextField(props: TextFieldProps) {
  const rest = omit(
    props,
    'clearLabel',
    'description',
    'disabled',
    'error',
    'label',
    'name',
    'onValueChange',
    'readOnly',
    'required',
    'start',
    'style',
    'value',
  )

  let inputRef: HTMLInputElement | undefined

  const disabled = () => {
    return props.disabled ?? false
  }

  return (
    <BaseTextField
      disabled={disabled()}
      name={props.name}
      readOnly={props.readOnly}
      required={props.required}
      validationState={props.error ? 'invalid' : 'valid'}
      value={props.value}
      onChange={props.onValueChange}
      {...attrs(styles.root, props.style)}
    >
      <Show when={props.label}>
        {(label) => {
          return <BaseTextField.Label {...attrs(text.marcellus13, styles.label)}>{label()}</BaseTextField.Label>
        }}
      </Show>

      <div {...attrs(styles.box)}>
        {props.start}

        <BaseTextField.Input
          {...rest}
          ref={(node: HTMLInputElement) => {
            inputRef = node
          }}
          {...attrs(text.marcellus16, styles.input, disabled() && styles.inputDisabled)}
        />

        <Show when={props.clearLabel && props.value !== '' && !disabled() ? props.clearLabel : undefined}>
          {(clearLabel) => {
            return (
              <IconButton
                aria-label={clearLabel()}
                size="small"
                style={styles.clear}
                onClick={() => {
                  props.onValueChange('')
                  inputRef?.focus()
                }}
              >
                <Icon name="close" />
              </IconButton>
            )
          }}
        </Show>
      </div>

      <FieldMessage
        Description={BaseTextField.Description}
        Error={BaseTextField.ErrorMessage}
        description={props.description}
        error={props.error}
      />
    </BaseTextField>
  )
}

const styles = create({
  box: {
    alignItems: 'center',
    backgroundColor: color.fieldBackground,
    borderColor: { ':focus-within': color.focusRing, default: color.border },
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    display: 'flex',
    gap: 8,
    height: 48,
    paddingInline: 16,
    transitionDuration: '150ms',
    transitionProperty: 'border-color',
    transitionTimingFunction: 'ease-out',
  },
  // Puts the 24px icon 16px from the edge, like the Figma close icon
  clear: {
    color: color.text,
    marginInlineEnd: -4,
  },
  input: {
    '::placeholder': { color: color.textMuted, opacity: 1 },
    backgroundColor: 'transparent',
    borderWidth: 0,
    color: color.text,
    flexGrow: 1,
    height: '100%',
    margin: 0,
    minWidth: 0,
    outlineStyle: 'none',
    padding: 0,
  },
  inputDisabled: {
    color: color.textDisabled,
    cursor: 'default',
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
})

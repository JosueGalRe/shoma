import { Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { Select as BaseSelect } from '@kobalte/core/select'
import { attrs, create, defaultMarker, when } from '@stylexjs/stylex'

import { FieldMessage } from '../field-message'
import { text } from '../text'
import { color } from '../tokens/color.stylex'

import { Icon } from './icon'

import type { IconName } from '../icon-paths'
import type { StyleXStyles } from '@stylexjs/stylex'

export interface SelectOption {
  // Beside the label in the list, and alone on an iconOnly trigger
  icon?: IconName
  label: string
  value: string
}

type SelectLabelProps = { 'aria-label'?: never; label: string } | { 'aria-label': string; label?: never }

export type SelectProps = SelectLabelProps & {
  description?: string
  disabled?: boolean
  error?: string
  // Figma "Dropdown Icon": a trigger as wide as the picked option's icon and the chevron
  iconOnly?: boolean
  name?: string
  onValueChange: (value: string) => void
  options: readonly SelectOption[]
  placeholder?: string
  style?: StyleXStyles
  value: string | null
}

// Figma "Dropdown": the Text Field box with a chevron, and a list of 48px items opening flush below it
export function Select(props: SelectProps) {
  const disabled = () => {
    return props.disabled ?? false
  }
  const iconOnly = () => {
    return props.iconOnly ?? false
  }
  const selectedOption = createMemo(() => {
    return (
      props.options.find((option) => {
        return option.value === props.value
      }) ?? null
    )
  })

  return (
    <BaseSelect<SelectOption>
      disabled={disabled()}
      name={props.name}
      optionTextValue="label"
      optionValue="value"
      options={[...props.options]}
      placeholder={iconOnly() ? <Icon name="question-mark" size={20} style={styles.valueIcon} /> : props.placeholder}
      placement={iconOnly() ? 'bottom-end' : 'bottom'}
      sameWidth={!iconOnly()}
      validationState={props.error ? 'invalid' : 'valid'}
      value={selectedOption()}
      onChange={(next) => {
        if (next !== null) {
          props.onValueChange(next.value)
        }
      }}
      itemComponent={(itemProps) => {
        const option = itemProps.item.rawValue

        return (
          <BaseSelect.Item item={itemProps.item} {...attrs(text.marcellus16, styles.item)}>
            <Show when={option.icon}>
              {(icon) => {
                return <Icon name={icon()} size={20} />
              }}
            </Show>

            <BaseSelect.ItemLabel>{option.label}</BaseSelect.ItemLabel>
          </BaseSelect.Item>
        )
      }}
      {...attrs(styles.root, props.style)}
    >
      <Show when={props.label}>
        {(label) => {
          return <BaseSelect.Label {...attrs(text.marcellus13, styles.label)}>{label()}</BaseSelect.Label>
        }}
      </Show>

      <BaseSelect.Trigger
        aria-label={props['aria-label']}
        {...attrs(defaultMarker(), text.marcellus16, styles.trigger, iconOnly() && styles.triggerIconOnly)}
      >
        <BaseSelect.Value<SelectOption>
          aria-label={iconOnly() ? (selectedOption()?.label ?? props.placeholder) : undefined}
          {...attrs(styles.value, disabled() && styles.valueDisabled)}
        >
          {(state) => {
            if (iconOnly()) {
              return <Icon name={state.selectedOption()?.icon ?? 'question-mark'} size={20} style={styles.valueIcon} />
            }

            return state.selectedOption()?.label
          }}
        </BaseSelect.Value>

        <BaseSelect.Icon {...attrs(styles.icon)}>
          <Icon name="arrow-down" size={20} />
        </BaseSelect.Icon>
      </BaseSelect.Trigger>

      <Show when={props.name}>
        <BaseSelect.HiddenSelect />
      </Show>

      <BaseSelect.Portal>
        <BaseSelect.Content {...attrs(styles.popup, iconOnly() && styles.popupFit)}>
          <BaseSelect.Listbox {...attrs(styles.listbox)} />
        </BaseSelect.Content>
      </BaseSelect.Portal>

      <FieldMessage
        Description={BaseSelect.Description}
        Error={BaseSelect.ErrorMessage}
        description={props.description}
        error={props.error}
      />
    </BaseSelect>
  )
}

const styles = create({
  icon: {
    display: 'flex',
    flexShrink: 0,
    transform: { default: 'rotate(0deg)', [when.ancestor('[data-expanded]')]: 'rotate(180deg)' },
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '150ms' },
    transitionProperty: 'transform',
    transitionTimingFunction: 'ease-out',
  },
  item: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    backgroundColor: { ':is([data-selected])': color.selected, default: color.menu },
    // Pointer or keyboard: the pressed wash over the item's own color, selected or not
    backgroundImage: {
      ':is([data-highlighted])': `linear-gradient(${color.pressed}, ${color.pressed})`,
      default: 'none',
    },
    color: color.text,
    cursor: 'pointer',
    display: 'flex',
    gap: 8,
    minHeight: 48,
    outlineStyle: 'none',
    paddingInline: 16,
    userSelect: 'none',
  },
  label: {
    color: color.textLabel,
    textTransform: 'uppercase',
  },
  listbox: {
    listStyle: 'none',
    margin: 0,
    padding: 0,
  },
  popup: {
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
    // Not in the Figma: its edge and shadow, or it blends into the fields it opens over
    borderColor: color.border,
    borderStyle: 'solid',
    borderWidth: 1,
    boxShadow: '0 12px 32px rgb(0 0 0 / 45%)',
    boxSizing: 'border-box',
    maxHeight: 'var(--kb-popper-content-available-height, 320px)',
    opacity: { ':is([data-closed])': 0, default: 1 },
    outlineStyle: 'none',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    transform: { ':is([data-closed])': 'translateY(-4px)', default: 'translateY(0)' },
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '150ms' },
    transitionProperty: 'opacity, transform',
    transitionTimingFunction: 'ease-out',
    zIndex: 45,
  },
  // Its labels are wider than an icon trigger, which it lines up with on the right
  popupFit: {
    minWidth: 'var(--kb-popper-anchor-width)',
    width: 'max-content',
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  trigger: {
    WebkitTapHighlightColor: 'transparent',
    alignItems: 'center',
    backgroundColor: color.fieldBackground,
    borderColor: { ':focus-visible': color.focusRing, ':is([data-expanded])': color.focusRing, default: color.border },
    borderStyle: 'solid',
    borderWidth: 1,
    boxSizing: 'border-box',
    color: color.text,
    cursor: 'pointer',
    display: 'flex',
    gap: 8,
    height: 48,
    margin: 0,
    outlineStyle: 'none',
    paddingInline: 16,
    textAlign: 'start',
    transitionDuration: '150ms',
    transitionProperty: 'border-color',
    transitionTimingFunction: 'ease-out',
    width: '100%',
  },
  triggerIconOnly: {
    width: 'auto',
  },
  value: {
    color: { ':is([data-placeholder-shown])': color.textMuted, default: 'inherit' },
    flexGrow: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  valueDisabled: {
    color: color.textDisabled,
  },
  valueIcon: {
    display: 'block',
  },
})

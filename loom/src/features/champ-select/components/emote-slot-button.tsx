import { Show } from '@solidjs/web'

import { EmptySlot } from '@shoma/ui/empty-slot'
import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { EmoteSlotButtonProps } from './picker-types'

// Figma "Select Reactions" (389:16784): a slot by its name, with its emote over it. One without art keeps the mark
export function EmoteSlotButton(props: EmoteSlotButtonProps) {
  const { t } = useTranslation()
  const isEmpty = () => {
    return props.image === undefined
  }
  const ariaLabel = () => {
    return t('champSelect.emotes.slot', {
      emote: isEmpty() ? t('champSelect.emotes.none') : props.name,
      slot: props.label,
    })
  }

  return (
    <div {...attrs(styles.root)}>
      {/* One button for both, so it keeps the focus as it's filled or emptied */}
      <EmptySlot
        aria-label={ariaLabel()}
        disabled={props.disabled}
        icon={
          <Show when={props.image} fallback={<Icon name="emote" />}>
            {(src) => {
              return <FadeImage fallback={<Icon name="emote" />} src={src()} style={styles.image} />
            }}
          </Show>
        }
        style={[!isEmpty() && styles.filled, !isEmpty() && props.disabled && styles.disabled]}
        onClick={(event: MouseEvent) => {
          if (event.currentTarget instanceof HTMLElement) {
            props.onClick(event.currentTarget)
          }
        }}
      />

      <span aria-hidden="true" {...attrs(text.marcellus13, styles.label)}>
        {props.label}
      </span>
    </div>
  )
}

const styles = create({
  disabled: {
    opacity: 0.4,
  },
  filled: {
    backgroundColor: color.surface,
    borderColor: color.tileBorder,
    borderStyle: 'solid',
    borderWidth: 1,
    color: color.icon,
  },
  image: {
    display: 'block',
    height: '100%',
    objectFit: 'contain',
    width: '100%',
  },
  // Over the map's art, whatever it is
  label: {
    backgroundColor: color.artLabel,
    color: color.text,
    overflowWrap: 'anywhere',
    paddingInline: 4,
    textAlign: 'center',
  },
  root: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    minWidth: 0,
  },
})

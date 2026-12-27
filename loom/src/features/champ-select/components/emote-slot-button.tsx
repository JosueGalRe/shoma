import { EmptySlot } from '@shoma/ui/empty-slot'
import { FadeImage } from '@shoma/ui/fade-image'
import { Icon } from '@shoma/ui/icon'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import type { EmoteSlotButtonProps } from './picker-types'

// Figma "Select Reactions" (389:16784): a slot by its name, with its emote over it. One without art keeps the mark
export function EmoteSlotButton({ disabled, image, label, name, onClick }: EmoteSlotButtonProps) {
  const { t } = useTranslation()
  const mark = <Icon name="emote" />
  const isEmpty = image === undefined
  const ariaLabel = t('champSelect.emotes.slot', { emote: isEmpty ? t('champSelect.emotes.none') : name, slot: label })

  return (
    <div {...props(styles.root)}>
      {/* One button for both, so it keeps the focus as it's filled or emptied */}
      <EmptySlot
        aria-label={ariaLabel}
        disabled={disabled}
        icon={image ? <FadeImage fallback={mark} src={image} style={styles.image} /> : mark}
        style={[!isEmpty && styles.filled, !isEmpty && disabled && styles.disabled]}
        onClick={({ currentTarget }) => {
          onClick(currentTarget)
        }}
      />

      <span aria-hidden {...props(text.marcellus13, styles.label)}>
        {label}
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

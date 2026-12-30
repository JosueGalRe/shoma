import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { InfoSheetProps } from './picker-types'

// A tile's info badge: the spell's or rune's name and what it does, as the client describes it
export function InfoSheet(props: InfoSheetProps) {
  const { t } = useTranslation()

  return (
    <BottomSheet
      closeLabel={t('common.back')}
      finalFocus={props.finalFocus}
      open={props.open}
      title={props.title}
      onOpenChange={props.onOpenChange}
    >
      <p {...attrs(text.body2, styles.body)}>{props.body}</p>
    </BottomSheet>
  )
}

const styles = create({
  body: {
    color: color.text,
    margin: 0,
    paddingBlockEnd: 16,
    whiteSpace: 'pre-line',
  },
})

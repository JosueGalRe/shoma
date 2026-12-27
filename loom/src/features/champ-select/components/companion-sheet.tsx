import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { FadeImage } from '@shoma/ui/fade-image'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'

import { toPlainText } from './picker-utils'

import type { CompanionSheetProps } from './picker-types'

// A companion's info: its art, what the client says of it, and which of the player's own levels to take. In a full-height sheet, so a
// Toast stays under all of it, or it scrolls clear of one
export function CompanionSheet({ companion, disabledIds, finalFocus, onOpenChange, onPick, open, value }: CompanionSheetProps) {
  const { t } = useTranslation()
  const levels = companion?.levels ?? []
  const shown =
    levels.find(({ itemId }) => {
      return itemId === value
    }) ?? levels.at(-1)

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      finalFocus={finalFocus}
      open={open}
      title={shown?.name ?? ''}
      onOpenChange={onOpenChange}
    >
      <div {...props(styles.root)}>
        {shown?.loadoutsIcon ? <FadeImage src={communityDragonGameDataUrl(shown.loadoutsIcon)} style={styles.image} /> : null}

        <p {...props(text.body2, styles.description)}>{toPlainText(shown?.description ?? '')}</p>

        <RadioGroup
          aria-label={t('champSelect.companions.levels')}
          value={String(value ?? '')}
          onValueChange={(next: string) => {
            onPick(Number(next))
          }}
        >
          {levels.map(({ contentId, itemId, level }) => {
            return (
              <Radio
                key={itemId}
                disabled={disabledIds?.has(contentId)}
                label={t('champSelect.companions.level', { level })}
                value={String(itemId)}
              />
            )
          })}
        </RadioGroup>
      </div>
    </BottomSheet>
  )
}

const styles = create({
  description: {
    color: color.text,
    margin: 0,
    whiteSpace: 'pre-line',
  },
  image: {
    alignSelf: 'center',
    height: 120,
    objectFit: 'contain',
    width: 120,
  },
  root: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    paddingBlockEnd: 16,
  },
})

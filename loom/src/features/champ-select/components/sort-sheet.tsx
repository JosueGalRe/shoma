import { useState } from 'react'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import type { SortSheetProps } from './picker-types'

// Figma "Sort by" (159:16771, 345:28907): the client's orders, applied on APPLY. CLEAR goes back to the first one
export function SortSheet<Sort extends string>({ finalFocus, onApply, onOpenChange, open, sort, sorts }: SortSheetProps<Sort>) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(sort)
  const [wasOpen, setWasOpen] = useState(open)

  // Each opening starts on the applied order; resetting on close would move the mark while the sheet slides away
  if (open !== wasOpen) {
    setWasOpen(open)

    if (open) {
      setDraft(sort)
    }
  }

  function apply(next: Sort) {
    onApply(next)
    onOpenChange(false)
  }

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      finalFocus={finalFocus}
      footer={
        <div {...props(styles.actions)}>
          <Button
            onClick={() => {
              apply(draft)
            }}
          >
            {t('lobby.quickPlay.apply')}
          </Button>

          <Button
            variant="secondary"
            onClick={() => {
              const [first] = sorts

              apply(first.value)
            }}
          >
            {t('lobby.quickPlay.clear')}
          </Button>
        </div>
      }
      open={open}
      title={t('lobby.quickPlay.sortBy')}
      onOpenChange={onOpenChange}
    >
      <RadioGroup
        aria-label={t('lobby.quickPlay.sortBy')}
        style={styles.list}
        value={draft}
        onValueChange={(value: Sort) => {
          setDraft(value)
        }}
      >
        {sorts.map(({ label, value }) => {
          return <Radio key={value} label={label} value={value} />
        })}
      </RadioGroup>
    </BottomSheet>
  )
}

const styles = create({
  // Figma "Bottom Action": APPLY over CLEAR, 10 apart
  actions: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  // Figma: 16 between the options, 24 above them
  list: {
    gap: 16,
    paddingBlockStart: 14,
  },
})

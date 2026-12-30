import { For } from '@solidjs/web'
import { createSignal, untrack } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { SortSheetProps } from './picker-types'

// Figma "Sort by" (159:16771, 345:28907): the client's orders, applied on APPLY. CLEAR goes back to the first one
export function SortSheet<Sort extends string>(props: SortSheetProps<Sort>) {
  const { t } = useTranslation()
  // Each opening starts on the applied order; resetting on close would move the mark while the sheet slides away
  const [draft, setDraft] = createSignal<Sort>((prev) => {
    if (props.open) {
      return untrack(() => {
        return props.sort
      })
    }

    return (
      prev ??
      untrack(() => {
        return props.sort
      })
    )
  })

  function apply(next: Sort) {
    props.onApply(next)
    props.onOpenChange(false)
  }

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      finalFocus={props.finalFocus}
      footer={
        <div {...attrs(styles.actions)}>
          <Button
            onClick={() => {
              apply(draft())
            }}
          >
            {t('lobby.quickPlay.apply')}
          </Button>

          <Button
            variant="secondary"
            onClick={() => {
              const [first] = props.sorts

              apply(first.value)
            }}
          >
            {t('lobby.quickPlay.clear')}
          </Button>
        </div>
      }
      open={props.open}
      title={t('lobby.quickPlay.sortBy')}
      onOpenChange={props.onOpenChange}
    >
      <RadioGroup
        aria-label={t('lobby.quickPlay.sortBy')}
        style={styles.list}
        value={draft()}
        onValueChange={(value) => {
          const matched = props.sorts.find((option) => {
            return option.value === value
          })

          if (matched) {
            setDraft(() => {
              return matched.value
            })
          }
        }}
      >
        <For each={props.sorts}>
          {(option) => {
            return <Radio label={option.label} value={option.value} />
          }}
        </For>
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

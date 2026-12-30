import { For, Show } from '@solidjs/web'
import { createMemo } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { FadeImage } from '@shoma/ui/fade-image'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { communityDragonGameDataUrl } from '@/core/http/ddragon'
import { useTranslation } from '@/i18n'

import { toPlainText } from './picker-utils'

import type { CompanionSheetProps } from './picker-types'

// A companion's info: its art, what the client says of it, and which of the player's own levels to take. In a full-height sheet, so a
// Toast stays under all of it, or it scrolls clear of one
export function CompanionSheet(props: CompanionSheetProps) {
  const { t } = useTranslation()
  const levels = createMemo(() => {
    return props.companion?.levels ?? []
  })
  const shown = createMemo(() => {
    return (
      levels().find(({ itemId }) => {
        return itemId === props.value
      }) ?? levels().at(-1)
    )
  })

  return (
    <BottomSheet
      fullHeight
      closeLabel={t('common.back')}
      finalFocus={props.finalFocus}
      open={props.open}
      title={shown()?.name ?? ''}
      onOpenChange={props.onOpenChange}
    >
      <div {...attrs(styles.root)}>
        <Show when={shown()?.loadoutsIcon}>
          {(iconPath) => {
            return <FadeImage src={communityDragonGameDataUrl(iconPath())} style={styles.image} />
          }}
        </Show>

        <p {...attrs(text.body2, styles.description)}>{toPlainText(shown()?.description ?? '')}</p>

        <RadioGroup
          aria-label={t('champSelect.companions.levels')}
          value={String(props.value ?? '')}
          onValueChange={(next) => {
            props.onPick(Number(next))
          }}
        >
          <For each={levels()}>
            {(item) => {
              return (
                <Radio
                  disabled={props.disabledIds?.has(item.contentId)}
                  label={t('champSelect.companions.level', { level: item.level })}
                  value={String(item.itemId)}
                />
              )
            }}
          </For>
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

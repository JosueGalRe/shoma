import { For } from '@solidjs/web'

import { RadioGroup } from '@shoma/ui/radio-group'
import { create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { ModeTile } from './mode-tile'

import type { ModeStepProps } from './create-lobby-steps-types'

// Figma "Select Mode": the PvP modes as a two-column grid of the client's mode icons
export function ModeStep(props: ModeStepProps) {
  const { t } = useTranslation()

  return (
    <RadioGroup
      aria-label={t('createLobby.steps.mode')}
      style={styles.grid}
      value={props.modeId}
      onValueChange={props.onModeChange}
    >
      <For each={props.modes}>
        {(mode) => {
          return <ModeTile mode={mode} selected={mode.id === props.modeId} />
        }}
      </For>
    </RadioGroup>
  )
}

const styles = create({
  // 163px tiles as in the 412px frame, narrower on smaller phones
  grid: {
    columnGap: 16,
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 163px))',
    justifyContent: 'space-between',
    rowGap: 21,
  },
})

import { For, Show } from '@solidjs/web'

import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { OptionStepProps } from './create-lobby-steps-types'

// Figma "Select SubMode": the queues of the picked mode, named as the client names them
export function OptionStep(props: OptionStepProps) {
  const { t } = useTranslation()

  return (
    <RadioGroup
      aria-label={t('createLobby.steps.option')}
      style={styles.list}
      value={props.option === undefined ? '' : String(props.option)}
      onValueChange={(value) => {
        if (value === 'practice-tool') {
          props.onOptionChange('practice-tool')

          return
        }

        const parsed = Number(value)

        if (Number.isFinite(parsed)) {
          props.onOptionChange(parsed)
        }
      }}
    >
      <Show when={props.withPracticeTool}>
        <Radio label={t('createLobby.practiceTool')} style={styles.option} value="practice-tool" />
      </Show>

      <For each={props.queues}>
        {(queue) => {
          return <Radio label={queue.description} style={styles.option} value={String(queue.id)} />
        }}
      </For>
    </RadioGroup>
  )
}

const styles = create({
  list: {
    paddingInline: 24,
  },
  option: {
    textTransform: 'uppercase',
  },
})

import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { CategoryStepProps } from './create-lobby-steps-types'
import type { CreateLobbyCategory } from '@/features/lobby/create-lobby-types'

function isCreateLobbyCategory(value: string): value is CreateLobbyCategory {
  return value === 'pvp' || value === 'coop' || value === 'training' || value === 'custom'
}

// Figma "Select Categories": the kinds of game, indented under the title
export function CategoryStep(props: CategoryStepProps) {
  const { t } = useTranslation()

  return (
    <RadioGroup
      aria-label={t('createLobby.steps.category')}
      style={styles.list}
      value={props.category}
      onValueChange={(value) => {
        if (isCreateLobbyCategory(value)) {
          props.onCategoryChange(value)
        }
      }}
    >
      <Radio label={t('createLobby.categories.pvp')} style={styles.option} value="pvp" />

      <Radio label={t('createLobby.categories.coop')} style={styles.option} value="coop" />

      <Radio label={t('createLobby.categories.training')} style={styles.option} value="training" />

      <hr {...attrs(styles.divider)} />

      <Radio label={t('createLobby.categories.custom')} style={styles.option} value="custom" />
    </RadioGroup>
  )
}

const styles = create({
  // Figma: a 1px white rule sets the custom games apart from the queues
  divider: {
    borderBlockStartWidth: 1,
    borderColor: color.text,
    borderStyle: 'solid',
    borderWidth: 0,
    margin: 0,
  },
  list: {
    paddingInline: 24,
  },
  option: {
    textTransform: 'uppercase',
  },
})

import { Button } from '@shoma/ui/button'
import { Modal } from '@shoma/ui/modal'
import { create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { BanIntentModalProps } from './champ-select-screen-types'

// The client's ban-intent dialog: banning a champion someone on the team declared asks first, the player's own or an
// Ally's, by name
export function BanIntentModal(props: BanIntentModalProps) {
  const { t } = useTranslation()

  return (
    <Modal
      description={
        props.allyName === null
          ? t('champSelect.banIntent.descriptionSelf')
          : t('champSelect.banIntent.description', { name: props.allyName })
      }
      open={props.open}
      title={t(props.allyName === null ? 'champSelect.banIntent.titleSelf' : 'champSelect.banIntent.title')}
      onOpenChange={props.onOpenChange}
    >
      <Button
        style={styles.fullWidth}
        onClick={() => {
          props.onOpenChange(false)
          props.onBan()
        }}
      >
        {t('champSelect.banIntent.ban')}
      </Button>

      <Button
        style={styles.fullWidth}
        variant="secondary"
        onClick={() => {
          props.onOpenChange(false)
        }}
      >
        {t('common.cancel')}
      </Button>
    </Modal>
  )
}

const styles = create({
  fullWidth: {
    width: '100%',
  },
})

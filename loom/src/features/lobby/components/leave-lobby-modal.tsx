import { Button } from '@shoma/ui/button'
import { Modal } from '@shoma/ui/modal'
import { create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { LeaveLobbyModalProps } from './leave-lobby-modal-types'

// Leaving a party can't be undone without a new invite, so it asks first
export function LeaveLobbyModal(props: LeaveLobbyModalProps) {
  const { t } = useTranslation()

  return (
    <Modal open={props.open} title={t('lobby.leaveConfirm')} onOpenChange={props.onOpenChange}>
      <Button
        style={styles.fullWidth}
        onClick={() => {
          props.onOpenChange(false)
          props.onLeave()
        }}
      >
        {t('common.leave')}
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

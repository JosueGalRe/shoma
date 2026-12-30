import { Button } from '@shoma/ui/button'
import { Modal } from '@shoma/ui/modal'
import { create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { LobbyKickModalProps } from './lobby-screen-types'

// The client's kick dialog: KICK or CANCEL
export function LobbyKickModal(props: LobbyKickModalProps) {
  const { t } = useTranslation()

  return (
    <Modal open={props.open} title={t('lobby.memberMenu.kickConfirm', { name: props.name })} onOpenChange={props.onOpenChange}>
      <Button
        style={styles.fullWidth}
        onClick={() => {
          props.onOpenChange(false)
          props.onKick()
        }}
      >
        {t('lobby.memberMenu.kick')}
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

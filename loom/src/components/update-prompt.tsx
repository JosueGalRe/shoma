import { Button } from '@shoma/ui/button'
import { Modal } from '@shoma/ui/modal'
import { create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

interface UpdatePromptProps {
  onDismiss: () => void
  onUpdate: () => void
  open: boolean
}

// A new version of the PWA is waiting: reload into it now or keep the current one until the next launch
export function UpdatePrompt(props: UpdatePromptProps) {
  const { t } = useTranslation()

  return (
    <Modal
      open={props.open}
      description={t('update.body')}
      title={t('update.title')}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          props.onDismiss()
        }
      }}
    >
      <Button
        style={styles.fullWidth}
        onClick={() => {
          props.onUpdate()
        }}
      >
        {t('update.updateNow')}
      </Button>

      <Button
        style={styles.fullWidth}
        variant="secondary"
        onClick={() => {
          props.onDismiss()
        }}
      >
        {t('update.later')}
      </Button>
    </Modal>
  )
}

const styles = create({
  fullWidth: {
    width: '100%',
  },
})

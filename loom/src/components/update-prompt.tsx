import { Button } from '@shoma/ui/button'
import { Modal } from '@shoma/ui/modal'
import { create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

interface UpdatePromptProps {
  failed: boolean
  loadError: boolean
  onDismiss: () => void
  onUpdate: () => void
  open: boolean
  updating: boolean
}

// A new version of the PWA is waiting: reload into it now or keep the current one until the next launch
export function UpdatePrompt(props: UpdatePromptProps) {
  const { t } = useTranslation()

  function description() {
    if (props.failed) {
      return t('update.failed')
    }

    return props.loadError ? t('update.loadError') : t('update.body')
  }

  function action() {
    if (props.updating) {
      return t('update.updating')
    }

    return props.loadError ? t('update.reload') : t('update.updateNow')
  }

  return (
    <Modal
      open={props.open}
      description={<span role="status">{description()}</span>}
      title={props.loadError ? t('update.loadTitle') : t('update.title')}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          props.onDismiss()
        }
      }}
    >
      <Button
        aria-busy={props.updating}
        disabled={props.updating}
        style={styles.fullWidth}
        onClick={() => {
          props.onUpdate()
        }}
      >
        {action()}
      </Button>

      <Button
        disabled={props.updating}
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

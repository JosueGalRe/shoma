import { useEffect, useRef } from 'react'

import { Button } from '@shoma/ui/button'
import { Modal } from '@shoma/ui/modal'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import { champSelectSessionDescriptor, watchLcu } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'

import type { ChampSelectSession } from '../champ-select-actions'
import type { SaveConfirmModalProps } from './picker-types'

// Not in the Figma: what's about to change in the account, beyond this game, before it does
export function SaveConfirmModal({
  changes,
  description,
  finalFocus,
  isAllowed,
  onConfirm,
  onOpenChange,
  open,
}: SaveConfirmModalProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const cancel = useRef<HTMLButtonElement>(null)
  const sessions = useRef<readonly (ChampSelectSession | null)[] | null>(null)

  // Even a permission lost and restored between renders ends this decision.
  useEffect(() => {
    if (!open || !transport) {
      return undefined
    }

    const watch = watchLcu(champSelectSessionDescriptor, transport)

    sessions.current = watch.said

    return () => {
      sessions.current = null
      watch.stop()
    }
  }, [open, transport])

  return (
    <Modal
      description={description}
      finalFocus={finalFocus}
      initialFocus={cancel}
      style={styles.panel}
      open={open}
      title={t('champSelect.account.title')}
      onOpenChange={onOpenChange}
    >
      <ul {...props(styles.list)}>
        {changes.map(({ from, id, label, to }) => {
          return (
            <li key={id} {...props(text.body3, styles.change)}>
              {t('champSelect.account.change', { from, label, to })}
            </li>
          )
        })}
      </ul>

      <Button
        onClick={() => {
          onOpenChange(false)

          if (open && sessions.current?.every(isAllowed)) {
            onConfirm()
          }
        }}
      >
        {t('common.save')}
      </Button>

      <Button
        ref={cancel}
        variant="secondary"
        onClick={() => {
          onOpenChange(false)
        }}
      >
        {t('common.cancel')}
      </Button>
    </Modal>
  )
}

const styles = create({
  change: {
    color: color.text,
    overflowWrap: 'anywhere',
  },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    listStyle: 'none',
    margin: 0,
    maxHeight: '30dvh',
    overflowY: 'auto',
    padding: 0,
  },
  // Under the panel's own fade, so what's behind doesn't show through so much text
  panel: {
    backgroundColor: color.background,
  },
})

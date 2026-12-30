import { For } from '@solidjs/web'
import { createEffect, createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Modal } from '@shoma/ui/modal'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { champSelectSessionDescriptor, watchLcu } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useTranslation } from '@/i18n'

import type { ChampSelectSession } from '../champ-select-actions'
import type { SaveConfirmModalProps } from './picker-types'

// Not in the Figma: what's about to change in the account, beyond this game, before it does
export function SaveConfirmModal(props: SaveConfirmModalProps) {
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const [cancelButton, setCancelButton] = createSignal<HTMLButtonElement | undefined>(undefined)
  let sessions: readonly (ChampSelectSession | null)[] | null = null

  // Even a permission lost and restored between renders ends this decision.
  createEffect(
    () => {
      return { activeTransport: transport(), isOpen: props.open }
    },
    ({ activeTransport, isOpen }) => {
      if (!isOpen || !activeTransport) {
        return undefined
      }

      const watch = watchLcu(champSelectSessionDescriptor, activeTransport)

      sessions = watch.said

      return () => {
        sessions = null
        watch.stop()
      }
    },
  )

  return (
    <Modal
      description={props.description}
      finalFocus={props.finalFocus}
      initialFocus={() => {
        return cancelButton()
      }}
      open={props.open}
      style={styles.panel}
      title={t('champSelect.account.title')}
      onOpenChange={props.onOpenChange}
    >
      <ul {...attrs(styles.list)}>
        <For each={props.changes}>
          {(change) => {
            return (
              <li {...attrs(text.body3, styles.change)}>
                {t('champSelect.account.change', { from: change.from, label: change.label, to: change.to })}
              </li>
            )
          }}
        </For>
      </ul>

      <Button
        onClick={() => {
          const wasOpen = props.open
          const currentSessions = sessions

          props.onOpenChange(false)

          if (wasOpen && currentSessions?.every(props.isAllowed)) {
            props.onConfirm()
          }
        }}
      >
        {t('common.save')}
      </Button>

      <Button
        ref={setCancelButton}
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

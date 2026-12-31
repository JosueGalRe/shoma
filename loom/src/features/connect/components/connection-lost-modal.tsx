import { createEffect, createMemo, createSignal, onSettled } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { Modal } from '@shoma/ui/modal'
import { OverlayContainer } from '@shoma/ui/overlay-container'
import { create } from '@stylexjs/stylex'
import { onlineManager, useQueryClient } from '@tanstack/solid-query'

import { useNavigationStore } from '@/core/navigation'
import { useRelayStore } from '@/core/state/relay-store'
import { useUiStore } from '@/core/state/ui-store'
import { useTranslation } from '@/i18n'

import { useIsLossShown } from '../hooks/use-is-loss-shown'
import { useNoticeFocus } from '../hooks/use-notice-focus'

import { BlockBehind } from './block-behind'

import type { RelayLostReason } from '@/core/state/relay-store'

function getMessageKey(isOnline: boolean, reason: RelayLostReason | null) {
  if (!isOnline) {
    return 'connection.lost.offline'
  }

  return reason === 'client-closed' ? 'connection.lost.clientClosed' : 'connection.lost.pc'
}

function readRootOverlayContainer(): null {
  return null
}

// Figma "Errors" (451:38940): over any connected screen while the relay is away. The session stays and its client
// Tries again on its own; CLOSE leaves the dashboard DISCONNECTED until Conduit is back
export function ConnectionLostModal() {
  const { t } = useTranslation()
  const navigation = useNavigationStore()
  const queryClient = useQueryClient()
  const relay = useRelayStore()
  const ui = useUiStore()
  const isLost = createMemo(() => {
    return relay.status === 'lost'
  })
  const [isOnline, setIsOnline] = createSignal(onlineManager.isOnline())
  const isOpen = useIsLossShown()
  const finalFocus = useNoticeFocus(isOpen)

  onSettled(() => {
    setIsOnline(onlineManager.isOnline())

    return onlineManager.subscribe(() => {
      setIsOnline(onlineManager.isOnline())
    })
  })

  // A new loss opens it again
  createEffect(isLost, (lost) => {
    if (!lost) {
      ui.setLossDismissed(false)
    }
  })

  const close = () => {
    const { openChat, setLobbyInviteOverlayOpen, setLossDismissed, setOpenChat, setSettingsOpen } = useUiStore.getState()

    setLossDismissed(true)
    // Social stays, disconnected; its chat has no one to show
    setOpenChat({ ...openChat, open: false })
    setLobbyInviteOverlayOpen(false)
    setSettingsOpen(false)
    // The screens' data is from before the loss: the dashboard waits without it, and the client's phase loads again
    // Once it's back, taking the screens where the client is
    queryClient.removeQueries({ queryKey: ['lcu'] })
    navigation.replaceScreen({ screen: 'lobby' })
  }

  return (
    // Over the whole window, Social's panel too
    <OverlayContainer value={readRootOverlayContainer}>
      <Modal
        description={t(getMessageKey(isOnline(), relay.lostReason))}
        finalFocus={finalFocus}
        icon={isOnline() ? undefined : <Icon name="error" size={32} />}
        open={isOpen()}
        style={styles.panel}
        title={t('connection.lost.title')}
        onOpenChange={(open) => {
          if (!open) {
            close()
          }
        }}
      >
        <BlockBehind active={isOpen()} />

        <Button style={styles.fullWidth} variant="secondary" onClick={close}>
          {t('common.close')}
        </Button>
      </Modal>
    </OverlayContainer>
  )
}

const styles = create({
  fullWidth: {
    width: '100%',
  },
  // The Errors page draws the panel opaque, unlike the swap and match found ones
  panel: {
    backgroundImage: 'linear-gradient(#2d515c, #051019 69%)',
  },
})

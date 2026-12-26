import { useEffect, useSyncExternalStore } from 'react'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { Modal } from '@shoma/ui/modal'
import { OverlayContainer } from '@shoma/ui/overlay-container'
import { create } from '@stylexjs/stylex'
import { onlineManager, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { relayStoreSelectors, useRelayStore } from '@/core/state/relay-store'
import { uiStoreSelectors, useUiStore } from '@/core/state/ui-store'

import { useIsLossShown } from '../hooks/use-is-loss-shown'
import { useNoticeFocus } from '../hooks/use-notice-focus'

import { BlockBehind } from './block-behind'

import type { RelayLostReason } from '@/core/state/relay-store'

function subscribeToOnline(onChange: () => void): () => void {
  return onlineManager.subscribe(onChange)
}

function readIsOnline(): boolean {
  return onlineManager.isOnline()
}

function getMessageKey(isOnline: boolean, reason: RelayLostReason | null): string {
  if (!isOnline) {
    return 'connection.lost.offline'
  }

  return reason === 'client-closed' ? 'connection.lost.clientClosed' : 'connection.lost.pc'
}

// Figma "Errors" (451:38940): over any connected screen while the relay is away. The session stays and its client
// Tries again on its own; CLOSE leaves the dashboard DISCONNECTED until Conduit is back
export function ConnectionLostModal() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const isLost = useRelayStore(relayStoreSelectors.status) === 'lost'
  const lostReason = useRelayStore(relayStoreSelectors.lostReason)
  const isOnline = useSyncExternalStore(subscribeToOnline, readIsOnline)
  const setDismissed = useUiStore(uiStoreSelectors.setLossDismissed)
  const isOpen = useIsLossShown()
  const finalFocus = useNoticeFocus(isOpen)

  // A new loss opens it again
  useEffect(() => {
    if (!isLost) {
      setDismissed(false)
    }
  }, [isLost, setDismissed])

  const close = () => {
    const { openChat, setLobbyInviteOverlayOpen, setOpenChat } = useUiStore.getState()

    setDismissed(true)
    // Social stays, disconnected; its chat has no one to show
    setOpenChat({ ...openChat, open: false })
    setLobbyInviteOverlayOpen(false)
    // The screens' data is from before the loss: the dashboard waits without it, and the client's phase loads again
    // Once it's back, taking the screens where the client is
    queryClient.removeQueries({ queryKey: ['lcu'] })
    void navigate({ to: '/connected/lobby' })
  }

  return (
    // Over the whole window, Social's panel too
    <OverlayContainer value={null}>
      <Modal
        description={t(getMessageKey(isOnline, lostReason))}
        finalFocus={finalFocus}
        icon={isOnline ? undefined : <Icon name="error" size={32} />}
        open={isOpen}
        style={styles.panel}
        title={t('connection.lost.title')}
        onOpenChange={(open) => {
          if (!open) {
            close()
          }
        }}
      >
        <BlockBehind active={isOpen} />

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

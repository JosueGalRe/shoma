import { Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import { createSignal, onCleanup } from 'solid-js'

import { OverlayContainer, OverlayCounter } from '@shoma/ui/overlay-container'
import { ToastProvider } from '@shoma/ui/toast'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useSocialHistory } from '@/core/navigation'
import { useUiStore } from '@/core/state/ui-store'
import { TurnNotifications } from '@/features/champ-select/components/turn-notifications'
import { ConnectionLostModal } from '@/features/connect/components/connection-lost-modal'
import { useQueuePopFeedback } from '@/features/feedback/queue-pop-feedback'
import { GameflowTransitionOverlay } from '@/features/gameflow/components/gameflow-transition-overlay'
import { useGameflowNavigation } from '@/features/gameflow/hooks/use-gameflow-navigation'
import { ReceivedInvites } from '@/features/invites/components/received-invites'
import { KickedModal } from '@/features/lobby/components/kicked-modal'
import { ReadyCheckOverlay } from '@/features/ready-check/components/ready-check-overlay'
import { SocialScreen } from '@/features/social/components/social-screen'
import { useSocialDocked } from '@/features/social/hooks/use-social-docked'
import { useTranslation } from '@/i18n'

import { useDdragonPrefetch } from './-hooks/use-dd-prefetch'
import { useSocialWait } from './-hooks/use-social-wait'

export interface ConnectedRouteComponentProps {
  children?: JSX.Element
}

function PanelSlot(props: { onElement: (element: HTMLDivElement | null) => void }) {
  onCleanup(() => {
    props.onElement(null)
  })

  return <div ref={props.onElement} {...attrs(styles.panel)} />
}

// Each screen draws its own TopBar and background; this layout keeps only what runs across all of them, and in a wide
// Window, Social's panel beside the screens, with what opens over the screens kept over their column
export function ConnectedRouteComponent(props: ConnectedRouteComponentProps) {
  const { t } = useTranslation()
  const docked = useSocialDocked()
  const [panel, setPanel] = createSignal<HTMLDivElement | null>(null, { ownedWrite: true })
  const [overlays, setOverlays] = createSignal<HTMLDivElement | null>(null, { ownedWrite: true })
  const ui = useUiStore()
  const { countOverlay, isWaiting } = useSocialWait(docked)
  // Social over the screens leaves the snackbar at the bottom, as the Figma's Add Friend draws it, or over a chat's composer
  const isSocialOver = () => {
    return ui.isSocialOpen && !docked() && !isWaiting()
  }
  const screenToasts = () => {
    return docked() ? styles.dockedToasts : styles.toasts
  }

  useDdragonPrefetch()

  const { isTransitioning, phase, transitionTarget } = useGameflowNavigation()

  useSocialHistory(isWaiting, docked)

  useQueuePopFeedback(phase)

  return (
    <OverlayContainer
      value={() => {
        return docked() ? overlays() : null
      }}
    >
      <ToastProvider
        closeLabel={t('common.close')}
        hideOnExit={(id) => {
          return id.startsWith('invite:')
        }}
        style={isSocialOver() ? styles.toastsOverSocial : screenToasts()}
      >
        <div {...attrs(styles.columns)}>
          <OverlayCounter value={countOverlay}>
            <div {...attrs(styles.screen, docked() && styles.dockedScreen)}>
              <div {...attrs(styles.outlet)}>{props.children}</div>

              {/* What opens over the screens: the modals, sheets and toasts portal here when docked */}
              <div ref={setOverlays} data-overlays="" {...attrs(styles.overlays, docked() && styles.dockedOverlays)}>
                <ReceivedInvites />

                <KickedModal />

                <GameflowTransitionOverlay isOpen={isTransitioning()} targetRoute={transitionTarget()} />
              </div>
            </div>
          </OverlayCounter>

          <Show when={docked()}>
            <PanelSlot onElement={setPanel} />
          </Show>
        </div>

        <SocialScreen panel={docked() ? panel() : null} waiting={isWaiting()} />

        <ReadyCheckOverlay />

        <TurnNotifications />

        <ConnectionLostModal />
      </ToastProvider>
    </OverlayContainer>
  )
}

const styles = create({
  columns: {
    display: 'flex',
    flexGrow: 1,
    minHeight: 0,
  },
  // Contains the fixed overlays, so they stay over the screens' column; the screens' own backgrounds still reach the
  // Window's edges
  dockedOverlays: {
    contain: 'paint',
  },
  // The Figma's phone column, never under its 412px
  dockedScreen: {
    flexBasis: 480,
    maxWidth: 480,
    minWidth: 412,
  },
  // As `toasts`, in the overlays' own box, which already ends over the safe area
  dockedToasts: {
    bottom: 'max(24px, var(--toast-screen-foot, 0px) * var(--toast-screen, 1) + 16px, var(--toast-sheet-foot, 0px) + 16px)',
  },
  // Native scroll, not ScrollArea: Radix's display:table viewport breaks the screens that fill the height and center.
  // It keeps the screens not rewritten yet scrollable, as the old layout did
  outlet: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
    overflowY: 'auto',
  },
  // Over the screen, letting its taps through; what opens in it takes them again (styles.css)
  overlays: {
    inset: 0,
    pointerEvents: 'none',
    position: 'absolute',
    zIndex: 40,
  },
  // Social at the screens' right, as in the client; it gives up its width first. Contained, so the sheets Social opens
  // In it keep their fixed viewport to its box
  panel: {
    // The toasts are over the screens, not here
    '--toast-height': '0px',
    borderInlineStartColor: color.border,
    borderInlineStartStyle: 'solid',
    borderInlineStartWidth: 1,
    contain: 'paint',
    flexBasis: 412,
    flexShrink: 1,
    minWidth: 320,
    position: 'relative',
  },
  screen: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
    minWidth: 0,
    position: 'relative',
  },
  // Figma Swift Play lobby: the snackbar sits just over the screens' bottom action, whatever it holds, or a sheet's,
  // Alone if it's a full-height one
  toasts: {
    bottom:
      'max(24px + env(safe-area-inset-bottom), var(--toast-screen-foot, 0px) * var(--toast-screen, 1) + 16px + env(safe-area-inset-bottom), var(--toast-sheet-foot, 0px) + 16px)',
  },
  toastsOverSocial: {
    bottom:
      'max(24px + env(safe-area-inset-bottom), var(--toast-chat-foot, 0px) + 16px + env(safe-area-inset-bottom), var(--toast-sheet-foot, 0px) + 16px)',
  },
})

import { For, Show } from '@solidjs/web'
import { createEffect, createMemo, createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { FadeImage } from '@shoma/ui/fade-image'
import { Loader } from '@shoma/ui/loader'
import { Modal } from '@shoma/ui/modal'
import { OverlayContainer } from '@shoma/ui/overlay-container'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { createLcuQueryOptions, lobbySessionDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { BlockBehind } from '@/features/connect/components/block-behind'
import { useIsLossShown } from '@/features/connect/hooks/use-is-loss-shown'
import { useNoticeFocus } from '@/features/connect/hooks/use-notice-focus'
import { useLobbyQueueArt } from '@/features/lobby/hooks/use-lobby-queue-art'
import { useTranslation } from '@/i18n'

import { useIsReadyCheckShown } from '../hooks/use-is-ready-check-shown'
import { useReadyCheck } from '../hooks/use-ready-check'
import { useReadyCheckFreshness } from '../hooks/use-ready-check-freshness'
import { formatMatchDetails } from '../ready-check-utils'

import { ReadyCheckRing } from './ready-check-ring'

function readDialog(button: HTMLButtonElement | null): HTMLElement | null {
  return button?.closest<HTMLElement>('[role="alertdialog"]') ?? null
}

function windowOverlay(): HTMLElement | null {
  return null
}

// Figma "Looby/ Match Found" (309:60083), drawn for ARAM but the same for every queue: the map's ready-check art, the
// Countdown ring around the mode's icon, then map, queue and matchup. The LCU opens and closes it: once accepted or
// Out of time it stays up, locked, until the match starts or the queue resumes. Declining closes it, as in the client
export function ReadyCheckOverlay() {
  const readyCheck = useReadyCheck()
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const lobbySessionQuery = useQuery(() => {
    return createLcuQueryOptions(lobbySessionDescriptor, transport())
  })
  const queueArt = useLobbyQueueArt(() => {
    return readQueryData(lobbySessionQuery)?.queueId ?? null
  })
  const isAccepted = () => {
    return readyCheck.status === 'accepted'
  }
  const canAccept = () => {
    return readyCheck.status === 'pending' && !readyCheck.isResponding
  }
  const canDecline = () => {
    return readyCheck.timer > 0 && !readyCheck.isResponding
  }
  const [acceptButton, setAcceptButton] = createSignal<HTMLButtonElement | null>(null)
  const [declineButton, setDeclineButton] = createSignal<HTMLButtonElement | null>(null)

  // The press under way, and the confirmation it began in: let go after another, it may be on another match
  let pressed: { button: EventTarget; clock: number; isKey: boolean } | null = null

  function startPress(event: PointerEvent | KeyboardEvent) {
    if (!event.currentTarget) {
      return
    }

    const isKey = 'key' in event

    if (!isKey || (!event.repeat && (event.key === 'Enter' || event.key === ' '))) {
      pressed = {
        button: event.currentTarget,
        clock: readyCheck.isUpdating ? Number.NaN : readyCheck.clock,
        isKey,
      }
    }
  }

  function isOldPress(button: EventTarget, isKey: boolean) {
    return pressed?.button === button && pressed.isKey === isKey && pressed.clock !== readyCheck.clock
  }

  // A finger's click comes after a mouse's press, which would leave the focus on the button: an old one chooses nothing
  function keepFocus(event: MouseEvent) {
    if (event.currentTarget && isOldPress(event.currentTarget, false)) {
      event.preventDefault()
    }
  }

  // Only a pointer's click has a detail. One without its press, as assistive technology makes them, is new
  function endPress(event: MouseEvent) {
    if (event.currentTarget && isOldPress(event.currentTarget, event.detail === 0)) {
      event.stopPropagation()
      event.stopImmediatePropagation()
    }

    pressed = null
  }

  createEffect(
    () => {
      return [acceptButton(), declineButton()]
    },
    (buttons) => {
      const cleanups: (() => void)[] = []

      for (const button of buttons) {
        if (button) {
          button.addEventListener('click', endPress, { capture: true })
          button.addEventListener('keydown', startPress, { capture: true })
          button.addEventListener('mousedown', keepFocus, { capture: true })
          button.addEventListener('pointerdown', startPress, { capture: true })

          cleanups.push(() => {
            button.removeEventListener('click', endPress, { capture: true })
            button.removeEventListener('keydown', startPress, { capture: true })
            button.removeEventListener('mousedown', keepFocus, { capture: true })
            button.removeEventListener('pointerdown', startPress, { capture: true })
          })
        }
      }

      return () => {
        for (const cleanup of cleanups) {
          cleanup()
        }
      }
    },
  )

  // After a drop it may be another match, and nothing the client says tells which: whoever answers with the keyboard
  // Chooses again, as it drops, also while still updating, and after what it was got confirmed
  createEffect(
    () => {
      return { button: acceptButton(), drops: readyCheck.drops, isUpdating: readyCheck.isUpdating }
    },
    ({ button }) => {
      const dialog = readDialog(button)

      if (dialog?.contains(document.activeElement)) {
        dialog.focus({ preventScroll: true })
      }
    },
  )

  const isOpen = useIsReadyCheckShown()
  const isUnderNotice = useIsLossShown()
  const finalFocus = useNoticeFocus(isOpen)
  const matchDetails = createMemo(() => {
    return formatMatchDetails({ id: queueArt.mapId, name: queueArt.mapName }, queueArt.description, queueArt.playersPerTeam)
  })
  const hasDetails = createMemo(() => {
    return matchDetails().details.length > 0
  })
  const isAcceptSoftDisabled = () => {
    return canAccept() && readyCheck.isUpdating
  }
  const isDeclineSoftDisabled = () => {
    return canDecline() && readyCheck.isUpdating
  }

  return (
    // Over the whole window even with Social docked: over the warning to turn the phone, and with room for both answers
    <OverlayContainer value={windowOverlay}>
      <Modal
        finalFocus={finalFocus}
        // Back after a drop, on neither answer either
        initialFocus={() => {
          return useReadyCheckFreshness.getState().isReturning ? readDialog(acceptButton()) : true
        }}
        open={isOpen()}
        style={[styles.panel, queueArt.readyCheckUrl ? styles.art(`url("${queueArt.readyCheckUrl}")`) : undefined]}
        title={
          <ReadyCheckRing clock={readyCheck.clock} elapsedSeconds={readyCheck.elapsedSeconds} running={isOpen()}>
            <Show when={queueArt.iconUrl}>
              {(iconUrl) => {
                return (
                  <span {...attrs(styles.mode)}>
                    <FadeImage src={iconUrl()} style={[styles.icon, readyCheck.isUpdating && styles.iconUpdating]} />

                    <Show when={readyCheck.isUpdating}>
                      <Loader aria-label={t('gameflow.transition.updating')} style={styles.updating} />
                    </Show>
                  </span>
                )
              }}
            </Show>

            <span {...attrs(styles.name)}>
              <Show when={!queueArt.iconUrl && readyCheck.isUpdating}>
                <Loader aria-label={t('gameflow.transition.updating')} style={[styles.updating, styles.updatingAlone]} />
              </Show>

              {t('readyCheck.matchFound')}
            </span>
          </ReadyCheckRing>
        }
        description={
          hasDetails() ? (
            <span {...attrs(text.marcellus11, styles.details)}>
              <For each={matchDetails().details}>
                {(detail, index) => {
                  return (
                    <>
                      <Show when={index() > 0}>
                        <span aria-hidden="true" {...attrs(styles.dot)} />
                      </Show>

                      <span {...attrs(detail === matchDetails().matchup && styles.matchup)}>{detail}</span>
                    </>
                  )
                }}
              </For>
            </span>
          ) : undefined
        }
        // A decision only the buttons make, so Escape doesn't close it
        onOpenChange={() => {}}
      >
        {/* The notice of a lost connection blocks this one too */}
        <BlockBehind active={isOpen() && !isUnderNotice()} />

        <Button
          ref={setAcceptButton}
          aria-disabled={isAcceptSoftDisabled() ? 'true' : undefined}
          disabled={!canAccept()}
          style={[styles.fullWidth, isAcceptSoftDisabled() && styles.updatingPrimary]}
          onClick={() => {
            if (!canAccept() || readyCheck.isUpdating) {
              return
            }

            void readyCheck.accept()
          }}
        >
          {isAccepted() ? t('readyCheck.accepted') : t('readyCheck.accept')}
        </Button>

        <Button
          ref={setDeclineButton}
          aria-disabled={isDeclineSoftDisabled() ? 'true' : undefined}
          disabled={!canDecline()}
          style={[styles.fullWidth, isDeclineSoftDisabled() && styles.updatingSecondary]}
          variant="secondary"
          onClick={() => {
            if (!canDecline() || readyCheck.isUpdating) {
              return
            }

            void readyCheck.decline()
          }}
        >
          {t('readyCheck.decline')}
        </Button>
      </Modal>
    </OverlayContainer>
  )
}

const appear = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
})

const styles = create({
  // The Figma's map art at 75% over white, under the panel's gradient. The client's art is a disc, so it's drawn at
  // 150% of the panel's width for the disc to reach its corners
  // eslint-disable-next-line arrow-body-style
  art: (image: string) => ({
    backgroundImage: `linear-gradient(rgb(45 81 92 / 70%), rgb(5 16 25 / 70%) 69%), linear-gradient(rgb(255 255 255 / 25%), rgb(255 255 255 / 25%)), ${image}`,
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
    backgroundSize: '100% 100%, 100% 100%, 150% auto',
  }),
  details: {
    alignItems: 'center',
    columnGap: 16,
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    letterSpacing: '0.06em',
    rowGap: 4,
    textTransform: 'uppercase',
  },
  dot: {
    backgroundColor: 'currentColor',
    borderRadius: '50%',
    flexShrink: 0,
    height: 4,
    width: 4,
  },
  fullWidth: {
    width: '100%',
  },
  icon: {
    height: 40,
    objectFit: 'contain',
    width: 40,
  },
  iconUpdating: {
    opacity: 0.2,
  },
  // The Figma writes the names in capitals but keeps "5vs5" as is
  matchup: {
    textTransform: 'none',
  },
  mode: {
    display: 'flex',
    height: 40,
    position: 'relative',
    width: 40,
  },
  name: {
    position: 'relative',
  },
  // On a phone held sideways, the ring beside the answers; what still doesn't fit scrolls
  panel: {
    maxHeight: 'calc(100dvh - 16px)',
    overflowY: 'auto',
    paddingBottom: { '@media (max-height: 440px) and (min-width: 600px)': 12, default: 24 },
    // The ring's 173 and 16 at each side
    paddingInlineStart: { '@media (max-height: 440px) and (min-width: 600px)': 205, default: 16 },
    paddingTop: { '@media (max-height: 440px) and (min-width: 600px)': 12, default: 16 },
    width: {
      '@media (max-height: 440px) and (min-width: 600px)': 'min(560px, 100% - 56px)',
      default: 'min(356px, 100% - 56px)',
    },
  },
  // Over the mode's icon
  updating: {
    animationDuration: '150ms',
    animationName: appear,
    animationTimingFunction: 'ease-out',
    height: 40,
    inset: 0,
    position: 'absolute',
    width: 40,
  },
  // Without an icon, over the name and out of the flow, so neither the name nor the ring moves as it comes and goes
  updatingAlone: {
    bottom: 'calc(100% + 8px)',
    marginInline: 'auto',
    top: 'auto',
  },
  // Focusable while updating (aria-disabled), keeping the disabled appearance without removing the button from focus
  updatingPrimary: {
    backgroundImage: color.primaryGradientDisabled,
    borderColor: color.borderDisabled,
    boxShadow: 'none',
    color: color.textDisabled,
    cursor: 'default',
  },
  updatingSecondary: {
    backgroundColor: color.pressed,
    borderColor: 'transparent',
    color: color.textDisabled,
    cursor: 'default',
  },
})

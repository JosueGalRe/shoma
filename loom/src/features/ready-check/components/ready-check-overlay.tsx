import { Fragment, type KeyboardEvent, type MouseEvent, type PointerEvent, useLayoutEffect, useRef } from 'react'

import { Button } from '@shoma/ui/button'
import { FadeImage } from '@shoma/ui/fade-image'
import { Loader } from '@shoma/ui/loader'
import { Modal } from '@shoma/ui/modal'
import { OverlayContainer } from '@shoma/ui/overlay-container'
import { text } from '@shoma/ui/text'
import { create, keyframes, props } from '@stylexjs/stylex'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { createLcuQueryOptions, lobbySessionDescriptor } from '@/core/lcu/queries'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { BlockBehind } from '@/features/connect/components/block-behind'
import { useIsLossShown } from '@/features/connect/hooks/use-is-loss-shown'
import { useNoticeFocus } from '@/features/connect/hooks/use-notice-focus'
import { useLobbyQueueArt } from '@/features/lobby/hooks/use-lobby-queue-art'

import { useIsReadyCheckShown } from '../hooks/use-is-ready-check-shown'
import { useReadyCheck } from '../hooks/use-ready-check'
import { useReadyCheckFreshness } from '../hooks/use-ready-check-freshness'
import { formatMatchDetails } from '../ready-check-utils'

import { ReadyCheckRing } from './ready-check-ring'

function readDialog(button: HTMLButtonElement | null): HTMLElement | null {
  return button?.closest<HTMLElement>('[role="alertdialog"]') ?? null
}

// Figma "Looby/ Match Found" (309:60083), drawn for ARAM but the same for every queue: the map's ready-check art, the
// Countdown ring around the mode's icon, then map, queue and matchup. The LCU opens and closes it: once accepted or
// Out of time it stays up, locked, until the match starts or the queue resumes. Declining closes it, as in the client
export function ReadyCheckOverlay() {
  const { accept, clock, decline, drops, elapsedSeconds, isResponding, isUpdating, status, timer } = useReadyCheck()
  const { t } = useTranslation()
  const transport = useSharedLCUTransport()
  const lobbySessionQuery = useQuery(createLcuQueryOptions(lobbySessionDescriptor, transport))
  const { description, iconUrl, mapId, mapName, playersPerTeam, readyCheckUrl } = useLobbyQueueArt(
    lobbySessionQuery.data?.queueId ?? null,
  )
  const isAccepted = status === 'accepted'
  const canAccept = status === 'pending' && !isResponding
  const canDecline = timer > 0 && !isResponding
  const acceptRef = useRef<HTMLButtonElement>(null)

  // The press under way, and the confirmation it began in: let go after another, it may be on another match
  const pressed = useRef<{ button: EventTarget; clock: number; isKey: boolean }>(null)

  const startPress = (event: PointerEvent | KeyboardEvent) => {
    const isKey = 'key' in event

    if (!isKey || (!event.repeat && (event.key === 'Enter' || event.key === ' '))) {
      pressed.current = { button: event.currentTarget, clock: isUpdating ? Number.NaN : clock, isKey }
    }
  }

  const isOldPress = (button: EventTarget, isKey: boolean) => {
    const press = pressed.current

    return press?.button === button && press.isKey === isKey && press.clock !== clock
  }

  // A finger's click comes after a mouse's press, which would leave the focus on the button: an old one chooses nothing
  const keepFocus = (event: MouseEvent) => {
    if (isOldPress(event.currentTarget, false)) {
      event.preventDefault()
    }
  }

  // Only a pointer's click has a detail. One without its press, as assistive technology makes them, is new
  const endPress = (event: MouseEvent) => {
    if (isOldPress(event.currentTarget, event.detail === 0)) {
      event.stopPropagation()
    }

    pressed.current = null
  }

  // After a drop it may be another match, and nothing the client says tells which: whoever answers with the keyboard
  // Chooses again, as it drops, also while still updating, and after what it was got confirmed
  useLayoutEffect(() => {
    const dialog = readDialog(acceptRef.current)

    if (dialog?.contains(document.activeElement)) {
      dialog.focus({ preventScroll: true })
    }
    // eslint-disable-next-line react/exhaustive-effect-dependencies -- As each starts and as it ends
  }, [drops, isUpdating])

  const isOpen = useIsReadyCheckShown()
  const isUnderNotice = useIsLossShown()
  const finalFocus = useNoticeFocus(isOpen)
  const loader = isUpdating ? (
    <Loader aria-label={t('gameflow.transition.updating')} style={[styles.updating, !iconUrl && styles.updatingAlone]} />
  ) : null
  const { details, matchup } = formatMatchDetails({ id: mapId, name: mapName }, description, playersPerTeam)

  return (
    // Over the whole window even with Social docked: over the warning to turn the phone, and with room for both answers
    <OverlayContainer value={null}>
      <Modal
        finalFocus={finalFocus}
        // Back after a drop, on neither answer either
        initialFocus={() => {
          return useReadyCheckFreshness.getState().isReturning ? readDialog(acceptRef.current) : true
        }}
        open={isOpen}
        style={[styles.panel, readyCheckUrl ? styles.art(`url("${readyCheckUrl}")`) : undefined]}
        title={
          <ReadyCheckRing clock={clock} elapsedSeconds={elapsedSeconds}>
            {iconUrl ? (
              <span {...props(styles.mode)}>
                <FadeImage src={iconUrl} style={[styles.icon, isUpdating && styles.iconUpdating]} />

                {loader}
              </span>
            ) : null}

            <span {...props(styles.name)}>
              {iconUrl ? null : loader}

              {t('readyCheck.matchFound')}
            </span>
          </ReadyCheckRing>
        }
        description={
          details.length > 0 ? (
            <span {...props(text.marcellus11, styles.details)}>
              {details.map((detail, index) => {
                return (
                  <Fragment key={detail}>
                    {index > 0 ? <span aria-hidden {...props(styles.dot)} /> : null}

                    <span {...props(detail === matchup && styles.matchup)}>{detail}</span>
                  </Fragment>
                )
              })}
            </span>
          ) : undefined
        }
        // A decision only the buttons make, so Escape doesn't close it
        onOpenChange={() => {}}
      >
        {/* The notice of a lost connection blocks this one too */}
        <BlockBehind active={isOpen && !isUnderNotice} />

        <Button
          ref={acceptRef}
          disabled={!canAccept || isUpdating}
          focusableWhenDisabled={canAccept && isUpdating}
          style={styles.fullWidth}
          onClickCapture={endPress}
          onKeyDownCapture={startPress}
          onMouseDownCapture={keepFocus}
          onPointerDownCapture={startPress}
          onClick={() => {
            void accept()
          }}
        >
          {isAccepted ? t('readyCheck.accepted') : t('readyCheck.accept')}
        </Button>

        <Button
          disabled={!canDecline || isUpdating}
          focusableWhenDisabled={canDecline && isUpdating}
          style={styles.fullWidth}
          variant="secondary"
          onClickCapture={endPress}
          onKeyDownCapture={startPress}
          onMouseDownCapture={keepFocus}
          onPointerDownCapture={startPress}
          onClick={() => {
            void decline()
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
})

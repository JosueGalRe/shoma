import { createEffect, createMemo, createSignal, createUniqueId, Show } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { OtpField } from '@shoma/ui/otp-field'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { Logo } from '@/components/logo'
import { useTranslation } from '@/i18n'

import { CONNECTION_ERROR_KEYS } from '../connect-types'
import { CONNECT_CODE_LENGTH, isCompleteConnectCode } from '../connect-utils'
import { focusOnMount } from '../focus-utils'

import { ConnectLink } from './connect-link'

import type { PairingFormProps } from './pairing-form-types'

// Figma "Pairing Screen" (65:324): logo, instructions, code and the way to the scanner, centered, with the recent sessions
// At the bottom. Typing or pasting the last digit connects; a code that came complete (a link, a failed try) has CONNECT,
// Which the Figma doesn't draw
export function PairingForm(props: PairingFormProps) {
  const { t } = useTranslation()
  const instructionsId = createUniqueId()
  const [hasFormatError, setHasFormatError] = createSignal(false)
  const [scanLink, setScanLink] = createSignal<HTMLButtonElement | null>(null)
  const [sessionsLink, setSessionsLink] = createSignal<HTMLButtonElement | null>(null)

  const isComplete = createMemo(() => {
    return isCompleteConnectCode(props.code)
  })

  const errorMessage = createMemo(() => {
    if (hasFormatError()) {
      return t('connection.errors.invalidFormat')
    }

    if (!props.error) {
      return undefined
    }

    const key = CONNECTION_ERROR_KEYS.find((candidate) => {
      return candidate === props.error
    })

    return t(key ?? 'connection.errors.unknown')
  })

  // The last session may have been removed there
  const focusedView = createMemo(() => {
    return props.closedView === 'sessions' && !props.hasRecentSessions ? 'scan' : props.closedView
  })

  createEffect(
    () => {
      const target = focusedView()

      if (target === 'scan') {
        return scanLink()
      }

      if (target === 'sessions') {
        return sessionsLink()
      }

      return null
    },
    (element) => {
      if (element) {
        focusOnMount(element)
      }
    },
  )

  return (
    <main {...attrs(styles.root)}>
      <div {...attrs(styles.pairing)}>
        <h1>
          <Logo />
        </h1>

        <p id={instructionsId} {...attrs(text.heading3, styles.instructions)}>
          {t('connection.instructions')}
        </p>

        <OtpField
          aria-labelledby={instructionsId}
          error={errorMessage()}
          length={CONNECT_CODE_LENGTH}
          style={styles.code}
          value={props.code}
          onValueChange={(value) => {
            setHasFormatError(false)
            props.onCodeChange(value)
          }}
          onValueComplete={(value) => {
            props.onConnect(value)
          }}
          onValueInvalid={() => {
            setHasFormatError(true)
          }}
        />
      </div>

      <ConnectLink
        ref={setScanLink}
        onClick={() => {
          props.onOpen('scan')
        }}
      >
        {t('connection.openScan')}
      </ConnectLink>

      <div {...attrs(styles.actions)}>
        <div inert={!isComplete()} {...attrs(styles.connect, isComplete() && styles.connectShown)}>
          <Button
            style={styles.fullWidth}
            onClick={() => {
              props.onConnect(props.code)
            }}
          >
            {t('connection.connect')}
          </Button>
        </div>

        <Show when={props.hasRecentSessions}>
          <div {...attrs(styles.sessions)}>
            <ConnectLink
              ref={setSessionsLink}
              onClick={() => {
                props.onOpen('sessions')
              }}
            >
              {t('connection.openRecentSessions')}
            </ConnectLink>
          </div>
        </Show>
      </div>
    </main>
  )
}

const styles = create({
  // As tall as the room over the code, so that stays centered while there's room for both
  actions: {
    alignItems: 'center',
    display: 'flex',
    flexBasis: 0,
    flexDirection: 'column',
    flexGrow: 1,
    gap: 16,
    maxWidth: 328,
    paddingTop: 18,
    width: '100%',
  },
  // Slots, gap and two lines of error, so nothing under it moves when an error shows up
  code: {
    minHeight: 110,
  },
  // Its room is always there, so the code doesn't move when it shows up
  connect: {
    opacity: 0,
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
    width: '100%',
  },
  connectShown: {
    opacity: 1,
  },
  fullWidth: {
    width: '100%',
  },
  instructions: {
    color: color.text,
    textAlign: 'center',
  },
  pairing: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    gap: 30,
    maxWidth: 328,
  },
  // 16px sides so the 328px code still fits a 375px phone
  root: {
    '::before': { content: '""', flexBasis: 0, flexGrow: 1 },
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    paddingInline: 16,
    paddingTop: 24,
  },
  sessions: {
    marginTop: 'auto',
  },
})

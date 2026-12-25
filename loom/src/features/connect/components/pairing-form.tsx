import { useId, useState } from 'react'

import { Button } from '@shoma/ui/button'
import { OtpField } from '@shoma/ui/otp-field'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { create, props } from '@stylexjs/stylex'
import { useTranslation } from 'react-i18next'

import { Logo } from '@/components/logo'

import { CONNECT_CODE_LENGTH, isCompleteConnectCode } from '../connect-utils'
import { focusOnMount } from '../focus-utils'

import { ConnectLink } from './connect-link'

import type { PairingFormProps } from './pairing-form-types'

// Figma "Pairing Screen" (65:324): logo, instructions, code and the way to the scanner, centered, with the recent sessions
// At the bottom. Typing or pasting the last digit connects; a code that came complete (a link, a failed try) has CONNECT,
// Which the Figma doesn't draw
export function PairingForm({ closedView, code, error, hasRecentSessions, onCodeChange, onConnect, onOpen }: PairingFormProps) {
  const { t } = useTranslation()
  const instructionsId = useId()
  const [hasFormatError, setHasFormatError] = useState(false)
  const isComplete = isCompleteConnectCode(code)
  const errorMessage = hasFormatError ? t('connection.errors.invalidFormat') : error && t(error)
  // The last session may have been removed there
  const focusedView = closedView === 'sessions' && !hasRecentSessions ? 'scan' : closedView

  return (
    <main {...props(styles.root)}>
      <div {...props(styles.pairing)}>
        <h1>
          <Logo />
        </h1>

        <p id={instructionsId} {...props(text.heading3, styles.instructions)}>
          {t('connection.instructions')}
        </p>

        <OtpField
          aria-labelledby={instructionsId}
          error={errorMessage || undefined}
          length={CONNECT_CODE_LENGTH}
          style={styles.code}
          value={code}
          onValueChange={(value) => {
            setHasFormatError(false)
            onCodeChange(value)
          }}
          onValueComplete={onConnect}
          onValueInvalid={() => {
            setHasFormatError(true)
          }}
        />
      </div>

      <ConnectLink
        ref={focusedView === 'scan' ? focusOnMount : undefined}
        onClick={() => {
          onOpen('scan')
        }}
      >
        {t('connection.openScan')}
      </ConnectLink>

      <div {...props(styles.actions)}>
        <div inert={!isComplete} {...props(styles.connect, isComplete && styles.connectShown)}>
          <Button
            style={styles.fullWidth}
            onClick={() => {
              onConnect(code)
            }}
          >
            {t('connection.connect')}
          </Button>
        </div>

        {hasRecentSessions ? (
          <div {...props(styles.sessions)}>
            <ConnectLink
              ref={focusedView === 'sessions' ? focusOnMount : undefined}
              onClick={() => {
                onOpen('sessions')
              }}
            >
              {t('connection.openRecentSessions')}
            </ConnectLink>
          </div>
        ) : null}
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

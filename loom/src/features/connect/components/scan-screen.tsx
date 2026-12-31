import { createMemo, onSettled, Show } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Loader } from '@shoma/ui/loader'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { Logo } from '@/components/logo'
import { type TranslationKey, useTranslation } from '@/i18n'

import { useQrScanner } from '../scan/use-qr-scanner'

import { ConnectHeader } from './connect-header'
import { ConnectLink } from './connect-link'

import type { QrScannerStatus } from '../scan/use-qr-scanner-types'
import type { ScanScreenProps } from './scan-screen-types'

const MESSAGE_KEYS: Record<QrScannerStatus, TranslationKey> = {
  denied: 'connection.scan.denied',
  failed: 'connection.scan.failed',
  paused: 'connection.scan.paused',
  scanning: 'connection.scan.point',
  starting: 'connection.scan.starting',
  unavailable: 'connection.scan.unavailable',
}

// Figma "Scanner" (99:3600), without its line on the code's expiry. A code that isn't Conduit's says so and the camera
// Goes on; without a camera, its button tries again
export function ScanScreen(props: ScanScreenProps) {
  const { t } = useTranslation()
  let titleEl: HTMLHeadingElement | undefined

  const { hasUnknownCode, start, status, stop, videoRef } = useQrScanner({
    autoStart: () => {
      return props.autoStart
    },
    onCode: (code) => {
      props.onCode(code)
    },
  })

  const isUnknownCode = createMemo(() => {
    return status() === 'scanning' && hasUnknownCode()
  })

  const isError = createMemo(() => {
    return isUnknownCode() || status() === 'denied' || status() === 'failed' || status() === 'unavailable'
  })

  onSettled(() => {
    titleEl?.focus()
  })

  // The camera goes off with the tap, not when the screen has left
  const close = () => {
    stop()
    props.onClose()
  }

  const restart = () => {
    // Its button leaves
    titleEl?.focus()
    start()
  }

  return (
    <>
      <ConnectHeader onBack={close} />

      <main {...attrs(styles.root)}>
        <Logo />

        <h1
          ref={(element) => {
            titleEl = element
          }}
          tabindex={-1}
          {...attrs(text.heading3, styles.title)}
        >
          {t('connection.scan.title')}
        </h1>

        <div {...attrs(styles.finder)}>
          <video
            ref={videoRef}
            aria-hidden="true"
            disablepictureinpicture
            muted
            playsinline
            {...attrs(styles.video, status() === 'scanning' && styles.videoShown)}
          />

          <span {...attrs(styles.corner, styles.topLeft)} />

          <span {...attrs(styles.corner, styles.topRight)} />

          <span {...attrs(styles.corner, styles.bottomLeft)} />

          <span {...attrs(styles.corner, styles.bottomRight)} />

          <Show when={status() === 'starting'}>
            <Loader aria-label={t(MESSAGE_KEYS.starting)} style={styles.overlay} />
          </Show>

          <Show when={status() !== 'starting' && status() !== 'scanning'}>
            <Button size="medium" style={styles.overlay} variant="tertiary" onClick={restart}>
              {t('connection.scan.start')}
            </Button>
          </Show>
        </div>

        <p role="status" {...attrs(text.body2, styles.message, isError() && styles.error)}>
          {t(isUnknownCode() ? 'connection.scan.unknown' : MESSAGE_KEYS[status()])}
        </p>

        <ConnectLink onClick={close}>{t('connection.scan.enterCode')}</ConnectLink>
      </main>
    </>
  )
}

const fadeIn = keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
})

const styles = create({
  bottomLeft: { borderBottomWidth: 1, borderLeftWidth: 1, bottom: 0, left: 0 },
  bottomRight: { borderBottomWidth: 1, borderRightWidth: 1, bottom: 0, right: 0 },
  corner: {
    borderColor: color.text,
    borderStyle: 'solid',
    borderWidth: 0,
    // The Figma's white line has nothing to stand out from over a bright picture, as a QR on a white screen: a black line
    // All around it, soft at its edge
    filter:
      'drop-shadow(1px 0 0 #000) drop-shadow(-1px 0 0 #000) drop-shadow(0 1px 0 #000) drop-shadow(0 -1px 0 #000) drop-shadow(0 0 1px #000)',
    height: 52,
    pointerEvents: 'none',
    position: 'absolute',
    width: 52,
  },
  error: {
    color: color.danger,
  },
  finder: {
    alignItems: 'center',
    // The Figma's own grey, out of its palette
    backgroundColor: '#1d1d1d',
    display: 'flex',
    flexShrink: 0,
    height: 186,
    justifyContent: 'center',
    marginTop: 30,
    position: 'relative',
    width: 185,
  },
  // Three lines, so the link under it doesn't move with the message
  message: {
    color: color.text,
    marginTop: 8,
    maxWidth: 328,
    minHeight: '3.6rem',
    textAlign: 'center',
  },
  overlay: {
    animationDuration: '200ms',
    animationName: fadeIn,
    animationTimingFunction: 'ease-out',
  },
  root: {
    alignItems: 'center',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    justifyContent: 'center',
    paddingBlock: 24,
    paddingInline: 16,
  },
  title: {
    color: color.brand,
    marginTop: 30,
    maxWidth: 328,
    outlineStyle: 'none',
    textAlign: 'center',
  },
  topLeft: { borderLeftWidth: 1, borderTopWidth: 1, left: 0, top: 0 },
  topRight: { borderRightWidth: 1, borderTopWidth: 1, right: 0, top: 0 },
  video: {
    height: '100%',
    inset: 0,
    objectFit: 'cover',
    opacity: 0,
    // It lies over the button that turns the camera on, also while it's invisible
    pointerEvents: 'none',
    position: 'absolute',
    transitionDuration: '200ms',
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
    width: '100%',
  },
  videoShown: {
    opacity: 1,
  },
})

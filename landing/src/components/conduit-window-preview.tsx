import { createSignal, onCleanup } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { LINKS } from '../landing-data'

import { GoldOrnament } from './gold-ornament'
import { QrCodeSvg } from './qr-code-svg'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface ConduitWindowPreviewProps {
  readonly style?: StyleXStyles
}

const sampleCode = '482917'

export function ConduitWindowPreview(props: ConduitWindowPreviewProps) {
  const [copyLabel, setCopyLabel] = createSignal('Copy code')
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined
  let request = 0

  onCleanup(() => {
    request += 1
    globalThis.clearTimeout(timer)
  })

  async function copyCode() {
    request += 1

    const current = request
    let copied = false

    globalThis.clearTimeout(timer)

    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(sampleCode)
        copied = true
      } else if (document.execCommand) {
        // The Clipboard API is unavailable on local HTTP previews.
        const field = document.createElement('textarea')
        const focus = document.activeElement

        field.value = sampleCode
        field.readOnly = true
        field.style.position = 'fixed'
        field.style.opacity = '0'
        document.body.append(field)

        try {
          field.select()
          copied = document.execCommand('copy')
        } finally {
          field.remove()

          if (focus instanceof HTMLElement) {
            focus.focus({ preventScroll: true })
          }
        }
      }
    } catch (error) {
      if (!(error instanceof DOMException)) {
        throw error
      }
    }

    if (current !== request) {
      return
    }

    setCopyLabel(copied ? 'Copied' : 'Not copied')

    timer = globalThis.setTimeout(() => {
      setCopyLabel('Copy code')
    }, 2000)
  }

  return (
    <div aria-label="Conduit desktop preview" role="group" {...attrs(styles.frame, props.style)}>
      <div {...attrs(styles.window)}>
        <span {...attrs(styles.brand)}>Sho’ma</span>

        <div aria-hidden="true" {...attrs(styles.chrome)}>
          <span title="Settings" {...attrs(styles.icon)}>
            <Icon name="settings" />
          </span>

          <span title="Close" {...attrs(styles.icon)}>
            <Icon name="close" />
          </span>
        </div>

        <div aria-hidden="true" {...attrs(styles.headerRule)} />

        <span {...attrs(styles.title, styles.codeTitle)}>Pairing code</span>

        <span {...attrs(styles.digits)}>{`${sampleCode.slice(0, 3)} ${sampleCode.slice(3)}`}</span>

        <Button aria-live="polite" style={styles.copy} variant="secondary" onClick={copyCode}>
          {copyLabel()}
        </Button>

        <GoldOrnament orientation="vertical" style={styles.divider} />

        <span {...attrs(styles.title, styles.qrTitle)}>Scan from your phone</span>

        <QrCodeSvg label="Scan to open Loom" size={160} style={styles.qr} value={LINKS.app} />

        <div {...attrs(styles.footer)}>
          <span {...attrs(styles.status)}>Relay</span>

          <span {...attrs(styles.status)}>League Client</span>

          <span {...attrs(styles.devices)}>Devices</span>
        </div>
      </div>
    </div>
  )
}

// The ready state in conduit/src/native/view.rs uses absolute design coordinates.
const styles = create({
  brand: {
    color: '#d9c99b',
    fontFamily: font.display,
    fontSize: 34,
    left: 27,
    letterSpacing: -0.12,
    lineHeight: '44px',
    position: 'absolute',
    top: 14,
  },
  chrome: { color: color.icon, display: 'flex', gap: 9, left: 498, position: 'absolute', top: 16 },
  codeTitle: { left: 26, width: 270 },
  copy: {
    backgroundColor: { ':active': color.pressed, ':hover': 'rgb(116 169 185 / 8%)', default: 'transparent' },
    fontSize: 16,
    height: 48,
    left: 55.5,
    position: 'absolute',
    top: 247.5,
    width: 211,
  },
  devices: { color: color.brand, fontSize: 20, letterSpacing: '0.06em', textAlign: 'center', textDecoration: 'underline' },
  digits: {
    color: '#fff9eb',
    fontFamily: font.display,
    fontSize: 47,
    left: 26,
    letterSpacing: 3,
    lineHeight: '60px',
    position: 'absolute',
    textAlign: 'center',
    top: 161,
    width: 270,
  },
  divider: { height: 206, left: 296, position: 'absolute', top: 100 },
  footer: {
    '::before': {
      backgroundImage: 'linear-gradient(90deg, rgb(157 189 203 / 9%), rgb(157 189 203 / 24%), rgb(157 189 203 / 9%))',
      content: '""',
      height: 1,
      position: 'absolute',
      top: 0,
      width: '100%',
    },
    alignItems: 'center',
    backgroundColor: 'rgb(7 16 24 / 47%)',
    bottom: 0,
    display: 'grid',
    gridTemplateColumns: '148px 171px 250px',
    height: 60,
    paddingLeft: 24,
    position: 'absolute',
    width: '100%',
  },
  frame: {
    aspectRatio: '608 / 400',
    borderRadius: '2.63%',
    boxShadow: '0 28px 70px rgb(2 8 14 / 72%)',
    containerType: 'inline-size',
    minWidth: 0,
    overflow: 'hidden',
    position: 'relative',
    width: '100%',
  },
  headerRule: {
    backgroundImage: 'linear-gradient(90deg, rgb(146 180 195 / 25%), rgb(146 180 195 / 12%), rgb(146 180 195 / 25%))',
    height: 1,
    left: 25,
    position: 'absolute',
    top: 72,
    width: 558,
  },
  icon: { alignItems: 'center', borderRadius: '50%', display: 'flex', height: 40, justifyContent: 'center', width: 40 },
  qr: { left: 367, position: 'absolute', top: 146 },
  qrTitle: { left: 302, width: 290 },
  status: {
    '::before': {
      backgroundColor: '#8ad7b4',
      borderRadius: '50%',
      boxShadow: '0 0 0 3px rgb(138 215 180 / 8%)',
      content: '""',
      height: 7,
      width: 7,
    },
    alignItems: 'center',
    color: '#c0d3dc',
    display: 'flex',
    fontSize: 15.5,
    fontWeight: 500,
    gap: 8,
    letterSpacing: 0.1,
    paddingLeft: 3,
  },
  title: {
    fontSize: 23,
    fontWeight: 500,
    lineHeight: '32px',
    position: 'absolute',
    textAlign: 'center',
    top: 100,
  },
  window: {
    '::after': {
      borderColor: 'rgb(158 196 216 / 27%)',
      borderRadius: 16,
      borderStyle: 'solid',
      borderWidth: 1,
      content: '""',
      inset: 0,
      pointerEvents: 'none',
      position: 'absolute',
    },
    WebkitFontSmoothing: 'antialiased',
    backgroundColor: '#09131d',
    backgroundImage: `radial-gradient(211px 203px at 450px 225px, rgb(60 121 137 / 11.5%), rgb(60 121 137 / 8.05%) 32%, rgb(60 121 137 / 2.875%) 67%, transparent),
      radial-gradient(226px 196px at 166px 231px, rgb(49 96 125 / 10.5%), rgb(49 96 125 / 7.35%) 32%, rgb(49 96 125 / 2.625%) 67%, transparent),
      radial-gradient(410px 190px at 145px 3px, rgb(82 128 152 / 9%), rgb(82 128 152 / 6.3%) 32%, rgb(82 128 152 / 2.25%) 67%, transparent),
      linear-gradient(#132430, #0b1721, #09131d, #060f17)`,
    borderRadius: 16,
    color: color.text,
    fontFamily: font.body,
    height: 400,
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    top: 0,
    // Compute the unitless width ratio before first paint, without a resize observer.
    transform: 'scale(tan(atan2(100cqw, 608px)))',
    transformOrigin: 'top left',
    whiteSpace: 'nowrap',
    width: 608,
  },
})

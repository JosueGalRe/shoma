import { createSignal } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { color } from '@shoma/ui/tokens/color.stylex'
import { font } from '@shoma/ui/tokens/font.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useMessages } from '../i18n/locale'
import { LINKS } from '../landing-data'
import { viewTransition } from '../view-transition'

import { ConduitConnectionCode } from './conduit-connection-code'
import { GoldOrnament } from './gold-ornament'
import { QrCodeSvg } from './qr-code-svg'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface ConduitWindowPreviewProps {
  readonly style?: StyleXStyles
}

type Panel = 'settings' | 'devices'

export function ConduitWindowPreview(props: ConduitWindowPreviewProps) {
  const messages = useMessages()
  const [panel, setPanel] = createSignal<Panel | null>(null)
  let opener: HTMLElement | undefined

  function toggle(next: Panel) {
    return (event: MouseEvent & { currentTarget: HTMLElement }) => {
      opener = event.currentTarget

      viewTransition('conduit', () => {
        setPanel((current) => {
          return current === next ? null : next
        })
      })
    }
  }

  function dismiss(event: KeyboardEvent | MouseEvent) {
    if (event instanceof KeyboardEvent && (event.key !== 'Escape' || !panel())) {
      return
    }

    viewTransition('conduit', () => {
      setPanel(null)
    })

    opener?.focus({ preventScroll: true })
  }

  return (
    <div aria-label={messages().conduit.preview} role="group" {...attrs(styles.frame, props.style)}>
      <div {...attrs(styles.window)}>
        <span {...attrs(styles.brand)}>Sho’ma</span>

        <div {...attrs(styles.chrome)}>
          <IconButton
            aria-expanded={panel() === 'settings' ? 'true' : 'false'}
            aria-label={messages().conduit.settings}
            size="small"
            style={styles.pressable}
            onClick={toggle('settings')}
            onKeyDown={dismiss}
          >
            <Icon name="settings" />
          </IconButton>

          <IconButton
            aria-keyshortcuts="Escape"
            aria-label={messages().conduit.close}
            disabled={!panel()}
            size="small"
            style={[panel() && styles.pressable, styles.close]}
            onClick={dismiss}
            onKeyDown={dismiss}
          >
            <Icon name="close" />
          </IconButton>
        </div>

        <div aria-hidden="true" {...attrs(styles.headerRule)} />

        <span {...attrs(styles.title, styles.codeTitle)}>{messages().conduit.code}</span>

        <ConduitConnectionCode code="482917" style={styles.pressable} />

        <GoldOrnament orientation="vertical" style={styles.divider} />

        <span {...attrs(styles.title, styles.qrTitle)}>{messages().conduit.scan}</span>

        <QrCodeSvg label={messages().conduit.qr} size={160} style={styles.qr} value={LINKS.app} />

        <div {...attrs(styles.footer)}>
          <span {...attrs(styles.status)}>{messages().conduit.relay}</span>

          <span {...attrs(styles.status)}>{messages().conduit.league}</span>

          <Button
            aria-expanded={panel() === 'devices' ? 'true' : 'false'}
            size="medium"
            style={[styles.pressable, styles.devices]}
            variant="tertiary"
            onClick={toggle('devices')}
            onKeyDown={dismiss}
          >
            {messages().conduit.devices}
          </Button>
        </div>

        <div
          aria-hidden={panel() === 'settings' ? 'false' : 'true'}
          data-conduit-panel="settings"
          role="status"
          {...attrs(styles.panel, styles.settingsPanel)}
        >
          {messages().conduit.language}
        </div>

        <div
          aria-hidden={panel() === 'devices' ? 'false' : 'true'}
          data-conduit-panel="devices"
          role="status"
          {...attrs(styles.panel, styles.devicesPanel)}
        >
          {messages().conduit.linked}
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
  // Center the 32px buttons inside the native 40px slots at x=498 and x=547.
  chrome: { display: 'flex', gap: 17, left: 502, position: 'absolute', top: 20 },
  close: { color: color.icon },
  codeTitle: { left: 26, width: 270 },
  devices: {
    color: color.brand,
    fontFamily: font.body,
    fontSize: 20,
    height: 32,
    justifySelf: 'center',
    letterSpacing: '0.06em',
    paddingBlock: 0,
    paddingInline: 6,
    textDecoration: 'underline',
    textTransform: 'none',
  },
  devicesPanel: { right: 15, top: 307, width: 460 },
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
  panel: {
    backgroundColor: color.menu,
    borderColor: color.border,
    borderStyle: 'solid',
    borderWidth: 1,
    fontSize: 16,
    lineHeight: '30px',
    opacity: { ':is([aria-hidden="false"])': 1, default: 0 },
    pointerEvents: 'none',
    position: 'absolute',
    textAlign: 'center',
    transitionDuration: '150ms',
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
  },
  pressable: { backgroundColor: { ':active': color.pressed, ':hover': 'rgb(116 169 185 / 8%)', default: 'transparent' } },
  qr: { left: 367, position: 'absolute', top: 146 },
  qrTitle: { left: 302, width: 290 },
  settingsPanel: { right: 28, top: 62, width: 182 },
  status: {
    '::before': {
      backgroundImage: 'radial-gradient(circle, #8ad7b4 3.5px, rgb(138 215 180 / 8%) 3.5px)',
      borderRadius: '50%',
      content: '""',
      flexShrink: 0,
      height: 13,
      width: 13,
    },
    alignItems: 'center',
    color: '#c0d3dc',
    display: 'flex',
    fontSize: 15.5,
    fontWeight: 500,
    gap: 5,
    letterSpacing: 0.1,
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
    fontVariationSettings: '"opsz" 18',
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

import { Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'

import { AlertDialog } from '@kobalte/core/alert-dialog'
import { attrs, create } from '@stylexjs/stylex'

import { applyFocusTarget, type FocusTarget } from '../focus-target'
import { useCountedOverlay, useOverlayContainer } from '../overlay-container'
import { color } from '../tokens/color.stylex'
import { font } from '../tokens/font.stylex'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface ModalProps {
  // The answers, usually a primary and a secondary Button at full width
  children: JSX.Element
  description?: JSX.Element
  // What takes the focus as it closes, if not what had it before
  finalFocus?: FocusTarget
  // Over the title, e.g. the error icon of "No Internet Connection"
  icon?: JSX.Element
  // What takes the focus as it opens, if not its first button
  initialFocus?: FocusTarget
  onOpenChange: (open: boolean) => void
  open: boolean
  // Replaces the panel's background, e.g. the map art behind "Match found"
  style?: StyleXStyles
  // Usually text; "Match found" wraps it in its countdown ring
  title: JSX.Element
}

// Figma "Modal" (swap request, match found): a centered panel over the dimmed screen with a gradient border and
// Bracket corners. Built on AlertDialog because it asks for a decision: a stray tap outside must not dismiss it.
export function Modal(props: ModalProps) {
  const container = useOverlayContainer()

  useCountedOverlay(() => {
    return props.open
  })

  return (
    <AlertDialog open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialog.Portal mount={container() ?? undefined}>
        <AlertDialog.Overlay {...attrs(styles.backdrop)} />

        <AlertDialog.Content
          onCloseAutoFocus={(event) => {
            applyFocusTarget(event, props.finalFocus)
          }}
          onOpenAutoFocus={(event) => {
            applyFocusTarget(event, props.initialFocus)
          }}
          {...attrs(styles.popup, props.style)}
        >
          <span aria-hidden="true" {...attrs(styles.corner, styles.topLeft)} />

          <span aria-hidden="true" {...attrs(styles.corner, styles.topRight)} />

          <span aria-hidden="true" {...attrs(styles.corner, styles.bottomLeft)} />

          <span aria-hidden="true" {...attrs(styles.corner, styles.bottomRight)} />

          <Show when={props.icon}>
            {(icon) => {
              return (
                <span aria-hidden="true" {...attrs(styles.icon)}>
                  {icon()}
                </span>
              )
            }}
          </Show>

          <AlertDialog.Title {...attrs(styles.title)}>{props.title}</AlertDialog.Title>

          <Show when={props.description}>
            {(description) => {
              return <AlertDialog.Description {...attrs(styles.description)}>{description()}</AlertDialog.Description>
            }}
          </Show>

          {props.children}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog>
  )
}

const corner = 8

const styles = create({
  backdrop: {
    backgroundColor: color.overlay,
    inset: 0,
    opacity: { ':is([data-closed])': 0, default: 1 },
    position: 'fixed',
    transitionDuration: '200ms',
    transitionProperty: 'opacity',
    transitionTimingFunction: 'ease-out',
    zIndex: 60,
  },
  bottomLeft: {
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    bottom: corner,
    height: 48,
    left: corner,
  },
  bottomRight: {
    borderBottomWidth: 2,
    borderRightWidth: 2,
    bottom: corner,
    height: 48,
    right: corner,
  },
  // The white brackets in the panel's corners, taller at the bottom as in the Figma
  corner: {
    borderColor: color.text,
    borderStyle: 'solid',
    borderWidth: 0,
    pointerEvents: 'none',
    position: 'absolute',
    width: 36,
  },
  // The Figma's "Notification Message" under the title
  description: {
    color: color.text,
    fontFamily: font.display,
    fontSize: '0.875rem',
    letterSpacing: '0.06em',
    lineHeight: 1.25,
    margin: 0,
    textAlign: 'center',
  },
  icon: {
    alignSelf: 'center',
    display: 'flex',
  },
  popup: {
    backgroundImage: 'linear-gradient(rgb(45 81 92 / 70%), rgb(5 16 25 / 70%) 69%)',
    // Square corners, so border-image can paint the Figma's gradient stroke
    borderImageSlice: 1,
    borderImageSource: `linear-gradient(${color.focusRing}, #36c8f3)`,
    borderStyle: 'solid',
    borderWidth: 2,
    boxSizing: 'border-box',
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
    height: 'fit-content',
    insetBlockEnd: 'var(--overlay-bottom, env(safe-area-inset-bottom))',
    insetBlockStart: 'var(--overlay-top, env(safe-area-inset-top))',
    insetInline: 0,
    margin: 'auto',
    maxHeight:
      'calc(100% - 16px - var(--overlay-top, env(safe-area-inset-top)) - var(--overlay-bottom, env(safe-area-inset-bottom)))',
    maxWidth: 'var(--overlay-width, 100%)',
    opacity: { ':is([data-closed])': 0, default: 1 },
    outlineStyle: 'none',
    overflowY: 'auto',
    paddingBottom: 24,
    paddingInline: 16,
    paddingTop: 16,
    position: 'fixed',
    transform: { ':is([data-closed])': 'scale(0.96)', default: 'scale(1)' },
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'opacity, transform',
    transitionTimingFunction: 'ease-out',
    width: 'min(356px, 100% - 56px)',
    zIndex: 60,
  },
  title: {
    fontFamily: font.display,
    fontSize: '1rem',
    fontWeight: 400,
    letterSpacing: '0.06em',
    lineHeight: 1.25,
    margin: 0,
    paddingBlock: 10,
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  topLeft: {
    borderLeftWidth: 2,
    borderTopWidth: 2,
    height: 28,
    left: corner,
    top: corner,
  },
  topRight: {
    borderRightWidth: 2,
    borderTopWidth: 2,
    height: 28,
    right: corner,
    top: corner,
  },
})

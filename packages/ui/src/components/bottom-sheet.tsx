import { Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import { createEffect, createRenderEffect, onCleanup, untrack } from 'solid-js'

import { Drawer } from '@kobalte/core/drawer'
import { attrs, create } from '@stylexjs/stylex'

import { applyFocusTarget, type FocusTarget } from '../focus-target'
import { useCountedOverlay, useOverlayContainer } from '../overlay-container'
import { text } from '../text'
import { coverScreenFoot, sheetFoot } from '../toast-foot'
import { color } from '../tokens/color.stylex'
import { toast } from '../tokens/toast.stylex'

import { Icon } from './icon'
import { IconButton } from './icon-button'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface BottomSheetProps {
  children: JSX.Element
  // The close button's icon: the back arrow (Figma "Options", "Add Friend") or an X (Figma "Invite")
  closeIcon?: 'arrow-left' | 'close'
  // Shows the close button before the title
  closeLabel?: string
  description?: string
  // What takes the focus as it closes, if not what had it before
  finalFocus?: FocusTarget
  // Figma "Bottom Action": a bar pinned under the scrolling body, for the sheet's main button
  footer?: JSX.Element
  // Figma "Invite": the screen's whole height and a line under the header
  fullHeight?: boolean
  onOpenChange: (open: boolean) => void
  open: boolean
  style?: StyleXStyles
  title: string
}

function SheetFooter(props: { children: JSX.Element }) {
  const footerRef = sheetFoot()

  return (
    <div ref={footerRef} {...attrs(styles.footer)}>
      {props.children}
    </div>
  )
}

// Figma "Bottom Sheet": navy-600 panel with 16px top corners, sized to its content, swipe down to close.
// No backdrop: the Figma screens keep the page behind undimmed.
export function BottomSheet(props: BottomSheetProps) {
  const container = useOverlayContainer()

  const closeIcon = () => {
    return props.closeIcon ?? 'arrow-left'
  }
  const fullHeight = () => {
    return props.fullHeight ?? false
  }

  useCountedOverlay(() => {
    return props.open
  })

  createEffect(
    () => {
      return props.open && fullHeight()
    },
    (shouldCover) => {
      if (!shouldCover) {
        return undefined
      }

      return coverScreenFoot()
    },
  )

  // Kobalte 2.2's Drawer.Content strips onCloseAutoFocus; its inner DialogContent schedules focus restore
  // Via double-rAF (`afterPaint`) and loses its original opener if the Portal remounts on viewport resize.
  // Capture the opener outside the Portal and restore `finalFocus` (or the captured opener) right after that paint.
  let opener: Element | null = null
  let wasOpenForOpener = false
  let wasOpen = false
  let restoreRaf1: number | undefined
  let restoreRaf2: number | undefined

  function cancelPendingRestore() {
    if (restoreRaf1 !== undefined) {
      cancelAnimationFrame(restoreRaf1)
      restoreRaf1 = undefined
    }

    if (restoreRaf2 !== undefined) {
      cancelAnimationFrame(restoreRaf2)
      restoreRaf2 = undefined
    }
  }

  onCleanup(cancelPendingRestore)

  createRenderEffect(
    () => {
      return props.open
    },
    (isOpen) => {
      if (isOpen && !wasOpenForOpener) {
        opener = document.activeElement
      }

      wasOpenForOpener = isOpen
    },
  )

  createEffect(
    () => {
      return props.open
    },
    (isOpen) => {
      cancelPendingRestore()

      const closing = wasOpen && !isOpen

      wasOpen = isOpen

      if (closing) {
        const finalFocus = untrack(() => {
          return props.finalFocus
        })

        if (finalFocus === false) {
          return
        }

        const capturedOpener = opener

        const applyFinalFocus = () => {
          const active = document.activeElement

          if (active?.closest('[role="alertdialog"]:not([data-closed])')) {
            return
          }

          if (finalFocus !== undefined && finalFocus !== true) {
            const target = typeof finalFocus === 'function' ? finalFocus() : finalFocus

            if (target instanceof HTMLElement && target.isConnected && !target.closest('[inert]')) {
              target.focus({ preventScroll: true })
            }

            return
          }

          if (
            (!active || active === document.body || active.closest('[data-closed]')) &&
            capturedOpener instanceof HTMLElement &&
            capturedOpener.isConnected &&
            !capturedOpener.closest('[inert]')
          ) {
            capturedOpener.focus({ preventScroll: true })
          }
        }

        if (typeof requestAnimationFrame === 'function') {
          restoreRaf1 = requestAnimationFrame(() => {
            restoreRaf1 = undefined

            restoreRaf2 = requestAnimationFrame(() => {
              restoreRaf2 = undefined
              queueMicrotask(applyFinalFocus)
            })
          })
        } else {
          queueMicrotask(applyFinalFocus)
        }
      }
    },
  )

  return (
    <Drawer open={props.open} side="bottom" onOpenChange={props.onOpenChange}>
      <Drawer.Portal mount={container() ?? undefined}>
        <Drawer.Content
          onCloseAutoFocus={(event) => {
            applyFocusTarget(event, props.finalFocus)
          }}
          {...attrs(
            styles.popup,
            fullHeight() && styles.fullHeight,
            props.footer !== undefined && styles.withFooter,
            props.style,
          )}
        >
          <div {...attrs(styles.header, fullHeight() && styles.dividedHeader)}>
            <Show when={props.closeLabel}>
              {(closeLabel) => {
                return (
                  <Drawer.CloseButton aria-label={closeLabel()} as={IconButton}>
                    <Icon name={closeIcon()} />
                  </Drawer.CloseButton>
                )
              }}
            </Show>

            <Drawer.Title {...attrs(text.heading2, styles.title)}>{props.title}</Drawer.Title>
          </div>

          <div {...attrs(styles.body, fullHeight() && styles.bodyUnderToast)}>
            <Show when={props.description}>
              {(description) => {
                return <Drawer.Description {...attrs(text.heading3, styles.description)}>{description()}</Drawer.Description>
              }}
            </Show>

            {props.children}
          </div>

          <Show when={props.footer !== undefined}>
            <SheetFooter>{props.footer}</SheetFooter>
          </Show>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer>
  )
}

// The panel runs 48px below the screen edge so a drag upward never shows a gap under it
const bleed = '48px'

// With a toast over the footer, the body scrolls on until its end is above it
const underToast = `calc(10px + ${toast.room})`

// Over an open keyboard, less of the page above
const fullHeightValue = {
  '@container app (max-height: 500px)': `calc(100% - max(8px, var(--overlay-top, env(safe-area-inset-top))) + ${bleed})`,
  default: `calc(100% - max(24px, var(--overlay-top, env(safe-area-inset-top))) + ${bleed})`,
}

const styles = create({
  body: {
    display: 'flex',
    flexDirection: 'column',
    // Fills a full-height sheet, so the footer sits at the bottom
    flexGrow: 1,
    gap: 10,
    minHeight: 0,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingBlock: 10,
    paddingInline: 24,
  },
  // Only where the sheet's height doesn't follow its content
  bodyUnderToast: {
    paddingBlockEnd: underToast,
    paddingBlockStart: { '@container app (max-height: 500px)': 4, default: 10 },
    scrollPaddingBlockEnd: underToast,
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'padding-block-end',
    transitionTimingFunction: 'ease-out',
  },
  description: {
    color: color.text,
    margin: 0,
  },
  dividedHeader: {
    borderBottomColor: color.text,
    borderBottomStyle: 'solid',
    borderBottomWidth: 1,
  },
  footer: {
    backgroundColor: color.background,
    borderTopColor: color.text,
    borderTopStyle: 'solid',
    borderTopWidth: 1,
    flexShrink: 0,
    // Over an open keyboard, more room for the body
    paddingBlockStart: { '@container app (max-height: 500px)': 8, default: 16 },
    paddingBottom: {
      '@container app (max-height: 500px)': 'calc(8px + var(--overlay-bottom, env(safe-area-inset-bottom)))',
      default: 'calc(16px + var(--overlay-bottom, env(safe-area-inset-bottom)))',
    },
    paddingInline: 24,
  },
  // Leaves a strip of the page above, so it still reads as a sheet
  fullHeight: {
    height: fullHeightValue,
    maxHeight: fullHeightValue,
  },
  header: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: 10,
    paddingBlock: { '@container app (max-height: 500px)': 8, default: 16 },
    paddingInline: 24,
  },
  popup: {
    backgroundColor: color.sheet,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    bottom: 0,
    boxShadow: '0 -4px 32px 4px rgb(61 68 75 / 25%)',
    boxSizing: 'border-box',
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    left: 0,
    marginBottom: `-${bleed}`,
    marginInline: 'auto',
    maxHeight: `calc(100% - max(72px, var(--overlay-top, env(safe-area-inset-top))) + ${bleed})`,
    // Wider than any phone, so phones get the full width and desktop a centered column
    maxWidth: 480,
    outlineStyle: 'none',
    paddingBottom: `calc(24px + var(--overlay-bottom, env(safe-area-inset-bottom)) + ${bleed})`,
    position: 'fixed',
    right: 0,
    touchAction: 'auto',
    transitionDuration: {
      '@media (prefers-reduced-motion: reduce)': '0s',
      default: '400ms',
    },
    transitionProperty: 'transform',
    transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
    width: 'var(--overlay-width, 100%)',
    willChange: 'transform',
    zIndex: 40,
  },
  title: {
    margin: 0,
  },
  // The footer reaches the screen's bottom edge instead
  withFooter: {
    paddingBottom: bleed,
  },
})

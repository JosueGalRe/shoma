import { Show } from '@solidjs/web'
import { type Accessor, createContext, createEffect, createSignal, onCleanup, onSettled, useContext } from 'solid-js'

import { Dialog } from '@kobalte/core/dialog'
import { Icon } from '@shoma/ui/icon'
import { IconButton } from '@shoma/ui/icon-button'
import { OverlayContainer } from '@shoma/ui/overlay-container'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { text } from '@shoma/ui/text'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create, keyframes } from '@stylexjs/stylex'

import { useIsLossShown } from '@/features/connect/hooks/use-is-loss-shown'
import { useIsReadyCheckShown } from '@/features/ready-check/hooks/use-is-ready-check-shown'

import type { SocialLayerProps } from '../social-types'

// The layer a nested one (a chat over Social) opened in, which takes the focus back when it closes
const ParentPopup = createContext<Accessor<HTMLDivElement | null> | null>(null)

// A screen that slides in over the current one, so Social and its chats open from any screen without leaving it. In a
// Wide window it docks in the panel beside the screens instead, without blocking them
export function SocialLayer(props: SocialLayerProps) {
  const [popup, setPopup] = createSignal<HTMLDivElement | null>(null)
  const parentPopup = useContext(ParentPopup)
  const docked = () => {
    return (props.panel ?? null) !== null
  }
  const isLossShown = useIsLossShown()
  const isReadyCheckShown = useIsReadyCheckShown()
  // The window's width may open it anew under the notice, or a match found, which keeps the focus
  const isUnderNotice = () => {
    return isLossShown() || isReadyCheckShown()
  }
  // What opened it. None when it opened along with the layer under it, as when the window's width opens both anew; and
  // The friends' rows go once the notice of a lost connection is closed
  let opener: Element | null = null
  let wasClosed = false
  let isKeyboardInteraction = false

  function onKeyDown() {
    isKeyboardInteraction = true
  }

  function onPointerDown() {
    isKeyboardInteraction = false
  }

  onSettled(() => {
    document.addEventListener('keydown', onKeyDown, { capture: true })
    document.addEventListener('pointerdown', onPointerDown, { capture: true })

    return () => {
      document.removeEventListener('keydown', onKeyDown, { capture: true })
      document.removeEventListener('pointerdown', onPointerDown, { capture: true })
    }
  })

  createEffect(
    () => {
      return props.open
    },
    (isOpen) => {
      if (isOpen && wasClosed) {
        opener = document.activeElement
      }

      wasClosed = !isOpen
    },
  )

  return (
    // Docking or undocking starts it over: a popup sliding out of the removed panel never finishes leaving
    <Show when={docked() ? 'docked' : 'over'} keyed>
      {(mode) => {
        onCleanup(() => {
          setPopup(null)
        })

        return (
          <Dialog
            modal={!docked() && !isUnderNotice()}
            open={props.open}
            // The notice's own tap or Escape is outside it, and closes only the notice
            onOpenChange={(next) => {
              if (!isUnderNotice()) {
                props.onOpenChange(next)
              }
            }}
          >
            <Dialog.Portal mount={props.panel ?? undefined}>
              <Dialog.Content
                ref={setPopup}
                data-social={mode}
                // Focus moves the default way for the keyboard only: after a tap or click, Chrome would ring the back arrow on
                // Opening and the button that opened it on closing. A tap leaves it in the layer underneath instead, ringless
                onCloseAutoFocus={(event) => {
                  if (isKeyboardInteraction && (!parentPopup || opener?.isConnected)) {
                    if (opener instanceof HTMLElement && opener.isConnected) {
                      event.preventDefault()
                      opener.focus({ preventScroll: true })
                    }

                    return
                  }

                  event.preventDefault()
                  parentPopup?.()?.focus({ preventScroll: true })
                }}
                onEscapeKeyDown={(event) => {
                  if (props.pinned || isUnderNotice()) {
                    event.preventDefault()
                  }
                }}
                onFocusOutside={(event) => {
                  if (docked() || isUnderNotice()) {
                    event.preventDefault()
                  }
                }}
                onInteractOutside={(event) => {
                  if (docked() || isUnderNotice()) {
                    event.preventDefault()
                  }
                }}
                onOpenAutoFocus={(event) => {
                  if (props.pinned || isUnderNotice()) {
                    event.preventDefault()

                    return
                  }

                  if (!isKeyboardInteraction) {
                    event.preventDefault()
                    popup()?.focus({ preventScroll: true })
                  }
                }}
                onPointerDownOutside={(event) => {
                  if (docked() || isUnderNotice()) {
                    event.preventDefault()
                  }
                }}
                {...attrs(
                  styles.popup,
                  props.wide && styles.wide,
                  docked() && styles.docked,
                  !props.pinned && (docked() ? styles.slideDocked : styles.slideOver),
                )}
              >
                <ScreenBackground />

                <header {...attrs(styles.header)}>
                  <Show when={!props.pinned}>
                    <Dialog.CloseButton aria-label={props.backLabel} as={IconButton}>
                      <Icon name="arrow-left" />
                    </Dialog.CloseButton>
                  </Show>

                  {props.leading}

                  <div {...attrs(styles.heading)}>
                    <Dialog.Title {...attrs(props.titleStyle, styles.title)}>{props.title}</Dialog.Title>

                    <Show when={props.subtitle !== undefined}>
                      <Dialog.Description {...attrs(text.body3, styles.title, styles.subtitle)}>
                        {props.subtitle}
                      </Dialog.Description>
                    </Show>
                  </div>

                  <Show when={props.actions}>
                    {(actions) => {
                      return <div {...attrs(styles.actions)}>{actions()}</div>
                    }}
                  </Show>
                </header>

                {/* Its sheets open in it too, in the panel when docked */}
                <OverlayContainer
                  value={() => {
                    return props.panel ?? null
                  }}
                >
                  <ParentPopup value={popup}>{props.children}</ParentPopup>
                </OverlayContainer>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog>
        )
      }}
    </Show>
  )
}

const slideInOver = keyframes({
  from: { transform: 'translateX(100vw)' },
  to: { transform: 'translateX(0)' },
})

const slideInDocked = keyframes({
  from: { transform: 'translateX(100%)' },
  to: { transform: 'translateX(0)' },
})

const styles = create({
  actions: {
    display: 'flex',
    gap: 8,
    marginInlineStart: 'auto',
  },
  // In the panel, over its whole box; contained, so the fixed background stays in it too. AppShell already pads the
  // Safe areas
  docked: {
    contain: 'paint',
    maxWidth: 'none',
    paddingBottom: 0,
    paddingLeft: 0,
    paddingRight: 0,
    paddingTop: 0,
    position: 'absolute',
  },
  // Figma "Title": 40px back button, 8 to the title, the actions at the end
  header: {
    alignItems: 'center',
    display: 'flex',
    flexShrink: 0,
    gap: 8,
    paddingBlock: 16,
    paddingInline: 24,
  },
  heading: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    minWidth: 0,
  },
  // The app's 480px column, as AppShell draws it
  popup: {
    backgroundColor: color.background,
    boxSizing: 'border-box',
    color: color.text,
    display: 'flex',
    flexDirection: 'column',
    inset: 0,
    marginInline: 'auto',
    maxWidth: 480,
    outlineStyle: 'none',
    paddingBottom: 'env(safe-area-inset-bottom)',
    paddingLeft: 'env(safe-area-inset-left)',
    paddingRight: 'env(safe-area-inset-right)',
    paddingTop: 'env(safe-area-inset-top)',
    position: 'fixed',
    zIndex: 30,
  },
  slideDocked: {
    animationDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '350ms' },
    animationName: { ':is([data-expanded])': slideInDocked, default: 'none' },
    animationTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
    transform: { ':is([data-closed])': 'translateX(100%)', default: 'translateX(0)' },
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '350ms' },
    transitionProperty: 'transform',
    transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
  },
  // Off the viewport's edge, not the column's: a wide window would otherwise show it beside the app before it slides in
  slideOver: {
    animationDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '350ms' },
    animationName: { ':is([data-expanded])': slideInOver, default: 'none' },
    animationTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
    transform: { ':is([data-closed])': 'translateX(100vw)', default: 'translateX(0)' },
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '350ms' },
    transitionProperty: 'transform',
    transitionTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
  },
  // Keeps its line while it's empty, so the header doesn't move once a count arrives
  subtitle: {
    color: color.textSecondary,
    minHeight: '1.2em',
  },
  title: {
    margin: 0,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  wide: {
    maxWidth: 'none',
  },
})

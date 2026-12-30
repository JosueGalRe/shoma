import { Portal, Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import { type Accessor, createSignal, createUniqueId, onCleanup, type Setter } from 'solid-js'

import { Toast } from '@kobalte/core/toast'
import { attrs, create } from '@stylexjs/stylex'

import { useOverlayContainer } from '../overlay-container'
import { text } from '../text'
import { toastBox } from '../toast-foot'
import { color } from '../tokens/color.stylex'
import { ToastContext, type ToastManager, type ToastOptions } from '../use-toast'

import { Button } from './button'
import { FadeImage } from './fade-image'
import { Icon } from './icon'
import { IconButton } from './icon-button'

import type { StyleXStyles } from '@stylexjs/stylex'

export interface ToastProviderProps {
  children: JSX.Element
  // Accessible name of every toast's close button
  closeLabel: string
  hideOnExit?: (id: string) => boolean
  // The viewport sits 24px above the bottom, or 16 over a sheet's footer; screens with bottom actions lift it with this,
  // And it glides between lifts, unless what it's over is moving it (toast-foot.ts)
  style?: StyleXStyles
}

interface ToastItemProps {
  closeLabel: string
  hiddenOnExit: boolean
  onUnmount: () => void
  options: Accessor<ToastOptions>
  toastId: number
}

function ToastItem(props: ToastItemProps) {
  const boxRef = toastBox()
  const isPersistent = () => {
    const current = props.options()

    return current.buttons !== undefined || current.timeout === 0
  }
  const duration = () => {
    const { timeout } = props.options()

    return timeout && timeout > 0 ? timeout : undefined
  }

  onCleanup(() => {
    props.onUnmount()
  })

  return (
    <Toast
      ref={boxRef}
      data-type={props.options().type}
      duration={duration()}
      persistent={isPersistent()}
      priority="low"
      toastId={props.toastId}
      onSwipeMove={
        props.options().buttons
          ? (event) => {
              event.preventDefault()
            }
          : undefined
      }
      {...attrs(styles.toast, bars[props.options().type], props.hiddenOnExit && styles.hideOnClose)}
    >
      <Show
        when={props.options().image}
        fallback={<Icon name={props.options().type === 'success' ? 'success' : 'error'} style={icons[props.options().type]} />}
      >
        {(image) => {
          return <FadeImage src={image()} style={styles.image} />
        }}
      </Show>

      <Toast.Title {...attrs(text.marcellus13, styles.title)}>{props.options().title}</Toast.Title>

      <Show
        when={props.options().buttons}
        fallback={
          <>
            <Show when={props.options().action}>
              {(action) => {
                return (
                  <Button
                    size="medium"
                    variant="tertiary"
                    onClick={() => {
                      action().onClick()
                      Toast.toaster.dismiss(props.toastId)
                    }}
                  >
                    {action().label}
                  </Button>
                )
              }}
            </Show>

            <Toast.CloseButton aria-label={props.closeLabel} as={IconButton} size="small">
              <Icon name="close" />
            </Toast.CloseButton>
          </>
        }
      >
        {(buttons) => {
          return <div {...attrs(styles.buttons)}>{buttons()()}</div>
        }}
      </Show>
    </Toast>
  )
}

interface ToastEntry {
  numericId: number
  options: Accessor<ToastOptions>
  setOptions: Setter<ToastOptions>
}

// Figma "Snackbar" (UI KIT): one at a time at the bottom of the screen; a newer one fades over the older
export function ToastProvider(props: ToastProviderProps) {
  const container = useOverlayContainer()
  const regionId = createUniqueId()
  const entries = new Map<string, ToastEntry>()
  let sequence = 0

  const manager: ToastManager = {
    add(options) {
      const id = options.id ?? `toast-${(sequence += 1)}`
      const existing = entries.get(id)

      if (existing !== undefined) {
        existing.setOptions(() => {
          return options
        })

        return id
      }

      const [readOptions, setOptions] = createSignal(options)
      const numericId = Toast.toaster.show(
        (toastProps) => {
          return (
            <ToastItem
              closeLabel={props.closeLabel}
              hiddenOnExit={props.hideOnExit?.(id) ?? false}
              options={readOptions}
              toastId={toastProps.toastId}
              onUnmount={() => {
                if (entries.get(id)?.numericId === numericId) {
                  entries.delete(id)
                }
              }}
            />
          )
        },
        { region: regionId },
      )

      entries.set(id, { numericId, options: readOptions, setOptions })

      return id
    },
    close(id) {
      const entry = entries.get(id)

      if (entry === undefined) {
        return
      }

      entries.delete(id)
      Toast.toaster.dismiss(entry.numericId)
    },
  }

  onCleanup(() => {
    for (const entry of entries.values()) {
      Toast.toaster.dismiss(entry.numericId)
    }

    entries.clear()
  })

  return (
    <ToastContext value={manager}>
      {props.children}

      <Portal mount={container() ?? undefined}>
        <Toast.Region limit={1} regionId={regionId} swipeDirection="down" topLayer>
          <Toast.List {...attrs(styles.viewport, props.style)} />
        </Toast.Region>
      </Portal>
    </ToastContext>
  )
}

const styles = create({
  buttons: {
    display: 'flex',
    flexShrink: 0,
  },
  hideOnClose: {
    display: { ':is([data-closed])': 'none', default: 'flex' },
  },
  // Figma: the art 24px, where the type's icon goes
  image: {
    flexShrink: 0,
    height: 24,
    objectFit: 'contain',
    width: 24,
  },
  title: {
    color: color.text,
    flexGrow: 1,
    margin: 0,
  },
  toast: {
    '::before': {
      content: '""',
      insetBlock: -1,
      insetInlineStart: -1,
      position: 'absolute',
      width: 4,
    },
    alignItems: 'center',
    backgroundColor: color.surface,
    borderColor: color.border,
    borderStyle: 'solid',
    borderWidth: 1,
    boxShadow: '0 12px 32px rgb(0 0 0 / 45%)',
    boxSizing: 'border-box',
    display: 'flex',
    gap: 14,
    minHeight: 54,
    opacity: { ':is([data-closed])': 0, default: 1 },
    paddingBlock: 10,
    paddingInlineEnd: 10,
    paddingInlineStart: 16,
    position: 'relative',
    // Follows the finger while swiping it away
    transform: {
      ':is([data-closed])': 'translateY(16px)',
      default: 'translate(var(--kb-toast-swipe-move-x, 0px), var(--kb-toast-swipe-move-y, 0px))',
    },
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: '200ms' },
    transitionProperty: 'opacity, transform',
    transitionTimingFunction: 'ease-out',
    width: '100%',
  },
  viewport: {
    // The sheet's footer already takes in the safe area
    bottom: 'max(24px + env(safe-area-inset-bottom), var(--toast-sheet-foot, 0px) + 16px)',
    display: 'flex',
    flexDirection: 'column',
    insetInline: 0,
    listStyle: 'none',
    margin: 0,
    marginInline: 'auto',
    padding: 0,
    position: 'fixed',
    transitionDuration: { '@media (prefers-reduced-motion: reduce)': '0s', default: 'var(--toast-glide, 200ms)' },
    transitionProperty: 'bottom',
    transitionTimingFunction: 'ease-out',
    width: 'min(364px, 100% - 48px)',
    zIndex: 50,
  },
})

const bars = create({
  error: { '::before': { backgroundColor: color.danger } },
  info: { '::before': { backgroundColor: color.info } },
  success: { '::before': { backgroundColor: color.success } },
})

const icons = create({
  error: { color: color.danger },
  info: { color: color.info },
  success: { color: color.success },
})

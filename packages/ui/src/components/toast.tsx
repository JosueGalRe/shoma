import { Portal, Show } from '@solidjs/web'
import type { JSX } from '@solidjs/web'
import {
  type Accessor,
  createContext,
  createSignal,
  createUniqueId,
  onCleanup,
  type Setter,
  untrack,
  useContext,
} from 'solid-js'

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

import type { ToastComponent, ToastComponentProps } from '@kobalte/core/toast'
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

  const hasStackedActions = () => {
    const current = props.options()

    return current.buttons === undefined && current.secondaryAction !== undefined
  }

  onCleanup(() => {
    props.onUnmount()
  })

  return (
    <Toast
      ref={(node) => {
        boxRef(node)

        // Kobalte closes on pointerup even if the custom swipe events were canceled.
        node.addEventListener(
          'pointermove',
          (event) => {
            if (props.options().buttons) {
              event.stopPropagation()
            }
          },
          { capture: true },
        )
      }}
      data-type={props.options().type}
      duration={duration()}
      persistent={isPersistent()}
      priority="low"
      toastId={props.toastId}
      onEscapeKeyDown={(event) => {
        if (props.options().buttons) {
          event.preventDefault()
        }
      }}
      {...attrs(
        styles.toast,
        hasStackedActions() && styles.toastStacked,
        bars[props.options().type],
        props.hiddenOnExit && styles.hideOnClose,
      )}
    >
      <div {...attrs(styles.headerRow)}>
        <Show
          when={props.options().image}
          fallback={
            <Icon
              name={props.options().icon ?? (props.options().type === 'success' ? 'success' : 'error')}
              style={icons[props.options().type]}
            />
          }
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
              <Show when={!hasStackedActions() && props.options().action}>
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
      </div>

      <Show when={hasStackedActions()}>
        <div {...attrs(styles.actionsRow)}>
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

          <Show when={props.options().secondaryAction}>
            {(action) => {
              return (
                <Button
                  size="medium"
                  style={styles.secondaryAction}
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
        </div>
      </Show>
    </Toast>
  )
}

interface VisibleToast {
  id: string
  numericId: number
  options: Accessor<ToastOptions>
  setOptions: Setter<ToastOptions>
}

// Kobalte retains dismissed renderers. Keep the shared renderer free of provider and action closures.
const ToastRenderer = createContext<ToastComponent>()

function renderToast(props: ToastComponentProps) {
  return useContext(ToastRenderer)?.(props)
}

// Time-sensitive requests come first, then notices and finally unanswered invites.
export function ToastProvider(props: ToastProviderProps) {
  const container = useOverlayContainer()
  const regionId = createUniqueId()
  const entries = new Map<string, ToastOptions>()
  let visible: VisibleToast | undefined
  let disposed = false
  let sequence = 0

  function showNext() {
    const queued = [...entries]
    const next =
      queued.find(([, options]) => {
        return options.urgent
      }) ??
      queued.find(([, options]) => {
        return !options.buttons
      }) ??
      queued[0]

    if (visible) {
      if (next?.[0] === visible.id) {
        visible.setOptions(next[1])

        return
      }

      Toast.toaster.dismiss(visible.numericId)
      visible = undefined
    }

    if (next) {
      const [id, initial] = next
      const [options, setOptions] = createSignal(initial)
      const numericId = Toast.toaster.show(renderToast, { region: regionId })

      visible = { id, numericId, options, setOptions }
    }
  }

  function renderVisible(toastProps: ToastComponentProps) {
    const entry = visible
    const toastId = untrack(() => {
      return toastProps.toastId
    })

    if (!entry || entry.numericId !== toastId) {
      return null
    }

    return (
      <ToastItem
        closeLabel={props.closeLabel}
        hiddenOnExit={props.hideOnExit?.(entry.id) ?? false}
        options={entry.options}
        toastId={entry.numericId}
        onUnmount={() => {
          // Child cleanup runs before the provider's. Never promote a waiting entry during teardown.
          queueMicrotask(() => {
            if (visible === entry) {
              visible = undefined
              entries.delete(entry.id)
              showNext()
            }
          })
        }}
      />
    )
  }

  const manager: ToastManager = {
    add(options) {
      const id = options.id ?? `toast-${(sequence += 1)}`

      if (!disposed) {
        entries.set(id, options)
        showNext()
      }

      return id
    },
    close(id) {
      if (entries.delete(id) && visible?.id === id) {
        showNext()
      }
    },
  }

  onCleanup(() => {
    disposed = true
    entries.clear()
    showNext()
  })

  return (
    <ToastContext value={manager}>
      {props.children}

      <Portal mount={container() ?? undefined}>
        <ToastRenderer value={renderVisible}>
          <Toast.Region limit={1} regionId={regionId} swipeDirection="down" topLayer>
            <Toast.List {...attrs(styles.viewport, props.style)} />
          </Toast.Region>
        </ToastRenderer>
      </Portal>
    </ToastContext>
  )
}

const styles = create({
  actionsRow: {
    alignItems: 'center',
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    paddingInlineStart: 38,
  },
  buttons: {
    display: 'flex',
    flexShrink: 0,
  },
  headerRow: {
    alignItems: 'center',
    display: 'flex',
    gap: 14,
    width: '100%',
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
  secondaryAction: {
    color: { ':hover': color.text, default: color.textSecondary },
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
    flexDirection: 'column',
    gap: 10,
    justifyContent: 'center',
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
  toastStacked: {
    alignItems: 'stretch',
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
    maxWidth: 'var(--overlay-width, 100%)',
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

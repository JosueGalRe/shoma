import type { ReactNode } from 'react'

import { Toast } from '@base-ui/react/toast'
import { create, props } from '@stylexjs/stylex'

import { useOverlayContainer } from '../overlay-container'
import { text } from '../text'
import { toastBox } from '../toast-foot'
import { color } from '../tokens/color.stylex'

import { Button } from './button'
import { FadeImage } from './fade-image'
import { Icon } from './icon'
import { IconButton } from './icon-button'

import type { ToastData, ToastType } from '../use-toast'
import type { StyleXStyles } from '@stylexjs/stylex'

// Figma "Snackbar" (UI KIT): one at a time at the bottom of the screen; a newer one fades over the older
export function ToastProvider({
  children,
  closeLabel,
  hideOnExit,
  style,
}: {
  children: ReactNode
  // Accessible name of every toast's close button
  closeLabel: string
  hideOnExit?: (id: string) => boolean
  // The viewport sits 24px above the bottom, or 16 over a sheet's footer; screens with bottom actions lift it with this,
  // And it glides between lifts, unless what it's over is moving it (toast-foot.ts)
  style?: StyleXStyles
}) {
  const container = useOverlayContainer()

  return (
    <Toast.Provider limit={1}>
      {children}

      <Toast.Portal container={container ?? undefined}>
        <Toast.Viewport {...props(styles.viewport, style)}>
          <ToastList closeLabel={closeLabel} hideOnExit={hideOnExit} />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  )
}

function ToastList({ closeLabel, hideOnExit }: { closeLabel: string; hideOnExit?: (id: string) => boolean }) {
  const { toasts } = Toast.useToastManager<ToastData>()

  return toasts.map((toast) => {
    // Leave the root to finish closing, without keeping expired actions mounted.
    if (toast.transitionStatus === 'ending' && hideOnExit?.(toast.id)) {
      return <Toast.Root key={toast.id} toast={toast} {...props(styles.removed)} />
    }

    const type = isToastType(toast.type) ? toast.type : 'info'
    const buttons = toast.data?.buttons
    const image = toast.data?.image

    return (
      <Toast.Root
        key={toast.id}
        // Not one on its way out, nor under a newer one: their heights would add up
        ref={toast.transitionStatus === 'ending' || toast.limited === true ? undefined : toastBox}
        swipeDirection={buttons ? [] : undefined}
        toast={toast}
        {...props(styles.toast, bars[type], (toast.transitionStatus !== undefined || toast.limited === true) && styles.hidden)}
      >
        {image ? (
          <FadeImage src={image} style={styles.image} />
        ) : (
          <Icon name={type === 'success' ? 'success' : 'error'} style={icons[type]} />
        )}

        <Toast.Title {...props(text.marcellus13, styles.title)} />

        {buttons ? (
          <div {...props(styles.buttons)}>{buttons}</div>
        ) : (
          <>
            <Toast.Action render={<Button size="medium" variant="tertiary" />} />

            <Toast.Close
              render={
                <IconButton aria-label={closeLabel} size="small">
                  <Icon name="close" />
                </IconButton>
              }
            />
          </>
        )}
      </Toast.Root>
    )
  })
}

function isToastType(type: string | undefined): type is ToastType {
  return type === 'error' || type === 'info' || type === 'success'
}

const styles = create({
  buttons: {
    display: 'flex',
    flexShrink: 0,
  },
  // Enter, exit and replaced-by-a-newer-toast; Base UI waits for the transition before unmounting
  hidden: {
    opacity: 0,
    transform: { '@media (prefers-reduced-motion: reduce)': 'none', default: 'translateY(16px)' },
  },
  // Figma: the art 24px, where the type's icon goes
  image: {
    flexShrink: 0,
    height: 24,
    objectFit: 'contain',
    width: 24,
  },
  removed: {
    display: 'none',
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
    bottom: 0,
    boxShadow: '0 12px 32px rgb(0 0 0 / 45%)',
    boxSizing: 'border-box',
    display: 'flex',
    gap: 14,
    insetInline: 0,
    minHeight: 54,
    opacity: 1,
    paddingBlock: 10,
    paddingInlineEnd: 10,
    paddingInlineStart: 16,
    position: 'absolute',
    // Follows the finger while swiping it away (down or right)
    transform: 'translate(var(--toast-swipe-movement-x, 0px), var(--toast-swipe-movement-y, 0px))',
    transitionDuration: '200ms',
    transitionProperty: 'opacity, transform',
    transitionTimingFunction: 'ease-out',
  },
  viewport: {
    // The sheet's footer already takes in the safe area
    bottom: 'max(24px + env(safe-area-inset-bottom), var(--toast-sheet-foot, 0px) + 16px)',
    insetInline: 0,
    marginInline: 'auto',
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

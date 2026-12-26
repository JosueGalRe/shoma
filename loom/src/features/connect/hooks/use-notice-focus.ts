import { useLayoutEffect, useRef } from 'react'

// Who gets the focus when a notice over everything leaves, as its `finalFocus`: what had it before. The window's width may
// Have opened that anew under the notice: then the dialog on top, whoever's it is, which gives it back itself as it closes
export function useNoticeFocus(isShown: boolean): () => boolean {
  const before = useRef<Element>(null)
  const wasInSocial = useRef(false)

  useLayoutEffect(() => {
    if (isShown) {
      before.current = document.activeElement
      wasInSocial.current = Boolean(document.activeElement?.closest('[data-social]'))
    }
  }, [isShown])

  return () => {
    const focused = document.activeElement

    if (isShown || !focused) {
      return true
    }

    // Another notice has it, or the player moved it as this one left
    if (focused !== document.body && !focused.closest('[inert], [aria-hidden="true"], [data-closed]')) {
      return false
    }

    // Another notice still up leaves the rest inert
    const dialogs = [...document.querySelectorAll<HTMLElement>('[role$="dialog"]:not([data-closed])')].filter((dialog) => {
      return !dialog.closest('[inert]')
    })
    // Docked, Social's layers are dialogs too, but they block nothing; else they're drawn under the rest
    const blocking = dialogs.filter((dialog) => {
      return dialog.dataset.social !== 'docked'
    })
    const last = before.current
    const top =
      blocking.findLast((dialog) => {
        return !dialog.dataset.social
      }) ??
      blocking.at(-1) ??
      (wasInSocial.current && !last?.isConnected ? dialogs.at(-1) : undefined)

    // A button that no longer answers can't take it, and the dialog that had it takes it itself
    if (!top || (top !== last && top.contains(last) && !last?.matches(':disabled'))) {
      return true
    }

    // The dialog itself, not its first button, which Chrome would ring after a tap
    top.focus({ preventScroll: true })

    return false
  }
}

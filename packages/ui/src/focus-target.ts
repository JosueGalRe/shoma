// Target element (or boolean) to receive focus when a modal or sheet opens or closes
export type FocusTarget = boolean | HTMLElement | null | (() => boolean | HTMLElement | null | undefined)

export function applyFocusTarget(event: Event, target: FocusTarget | undefined): void {
  if (target === undefined || target === true) {
    return
  }

  const resolved = typeof target === 'function' ? target() : target

  if (resolved === true || resolved === undefined) {
    return
  }

  if (resolved === false) {
    event.preventDefault()

    return
  }

  if (resolved instanceof HTMLElement) {
    event.preventDefault()
    resolved.focus()
  }
}

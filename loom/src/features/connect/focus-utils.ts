// A ref for what takes the focus as its screen opens, since the element that had it left with the last one
export function focusOnMount(element: HTMLElement | null): void {
  if (!element) {
    return
  }

  if (element.isConnected) {
    element.focus()

    return
  }

  // Solid refs fire before the element attaches to the document
  queueMicrotask(() => {
    if (element.isConnected) {
      element.focus()
    }
  })
}

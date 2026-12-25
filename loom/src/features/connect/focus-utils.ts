// A ref for what takes the focus as its screen opens, since the element that had it left with the last one
export function focusOnMount(element: HTMLElement | null): void {
  element?.focus()
}

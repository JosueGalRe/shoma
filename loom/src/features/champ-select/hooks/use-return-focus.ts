import { useRef } from 'react'

// The tab of the section that shows, which stays there whatever its content does
function findSectionTab(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-sections] [aria-selected="true"]')
}

// For what takes away or disables the very button that was tapped
export function focusSectionTab(): void {
  findSectionTab()?.focus({ preventScroll: true })
}

// Who gets the focus as a sheet or a dialog closes, as its `finalFocus`: the button that opened it, kept as it's tapped since
// Safari doesn't focus what's tapped, or the section's tab if it's gone or no longer answers
export function useReturnFocus() {
  const opener = useRef<HTMLElement>(null)

  return {
    finalFocus: (): HTMLElement | false | null => {
      const focused = document.activeElement

      // Something else took it, as a notice over everything
      if (focused && focused !== document.body && !focused.closest('[data-closed]')) {
        return false
      }

      return opener.current?.isConnected && !opener.current.matches(':disabled') ? opener.current : findSectionTab()
    },
    // Null for one that won't be of use after
    keepOpener: (button: HTMLElement | null) => {
      opener.current = button
    },
  }
}

import { flush } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { BottomSheetProps } from '@shoma/ui/bottom-sheet'

function renderSheet(sheetProps: Omit<BottomSheetProps, 'children'>) {
  render(() => {
    return (
      <BottomSheet {...sheetProps}>
        <p>Sort by Status</p>
      </BottomSheet>
    )
  })

  flush()
}

afterEach(() => {
  cleanup()
})

describe('@shoma/ui BottomSheet', () => {
  it('is a dialog named by its title', () => {
    renderSheet({
      onOpenChange: () => {},
      open: true,
      title: 'Options',
    })

    const dialog = document.querySelector('[role="dialog"]')
    const labelledBy = dialog?.getAttribute('aria-labelledby') ?? ''

    expect(document.getElementById(labelledBy)?.textContent).toBe('Options')
    expect(dialog?.textContent).toContain('Sort by Status')
  })

  it('closes from the back arrow', () => {
    const onOpenChange = vi.fn()

    renderSheet({ closeLabel: 'Back', onOpenChange, open: true, title: 'Options' })

    const closeButton = document.querySelector<HTMLButtonElement>('button[aria-label="Back"]')

    if (!closeButton) {
      throw new Error('BottomSheet did not render the close button')
    }

    fireEvent.click(closeButton)
    flush()

    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('renders nothing while closed', () => {
    renderSheet({
      onOpenChange: () => {},
      open: false,
      title: 'Options',
    })

    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })
})

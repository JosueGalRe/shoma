import { createSignal, flush } from 'solid-js'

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
  vi.useRealTimers()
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

  it.each(['reopen', 'dispose', 'stay closed'])('cancels stale focus restoration between frames: %s', async (action) => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    const [open, setOpen] = createSignal(true)
    const target = document.createElement('button')
    const focus = vi.spyOn(target, 'focus')
    const finalFocus = vi.fn(() => {
      return target
    })

    document.body.append(target)
    try {
      const view = render(() => {
        return (
          <BottomSheet finalFocus={finalFocus} open={open()} title="Options" onOpenChange={setOpen}>
            <p>Sort by Status</p>
          </BottomSheet>
        )
      })

      flush()
      setOpen(false)
      flush()
      vi.advanceTimersToNextFrame()
      await Promise.resolve()
      expect(finalFocus).not.toHaveBeenCalled()

      if (action === 'reopen') {
        setOpen(true)
        flush()
      } else if (action === 'dispose') {
        view.unmount()
      }

      vi.advanceTimersToNextFrame()
      await Promise.resolve()
      const expected = action === 'stay closed' ? 1 : 0

      expect(finalFocus).toHaveBeenCalledTimes(expected)
      expect(focus).toHaveBeenCalledTimes(expected)
    } finally {
      target.remove()
    }
  })

  it('captures a reactive focus target on close without tracking later changes', async () => {
    using warn = vi.spyOn(console, 'warn')

    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    const [open, setOpen] = createSignal(true)
    const button = document.createElement('button')
    const [target, setTarget] = createSignal<HTMLButtonElement | false>(button)

    document.body.append(button)
    try {
      render(() => {
        return (
          <BottomSheet finalFocus={target()} open={open()} title="Options" onOpenChange={setOpen}>
            <p>Sort by Status</p>
          </BottomSheet>
        )
      })
      flush()
      setOpen(false)
      flush()
      setTarget(false)
      flush()
      vi.advanceTimersToNextFrame()
      vi.advanceTimersToNextFrame()
      await Promise.resolve()
      expect(document.activeElement).toBe(button)
      expect(warn).not.toHaveBeenCalled()
    } finally {
      button.remove()
    }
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

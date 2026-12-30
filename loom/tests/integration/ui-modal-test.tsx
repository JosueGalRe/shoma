import { flush } from 'solid-js'

import { Modal } from '@shoma/ui/modal'
import { cleanup, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Modal', () => {
  it('is an alert dialog named by its title', () => {
    render(() => {
      return (
        <Modal open title="Swap for Camille?" onOpenChange={() => {}}>
          <button type="button">Accept</button>
        </Modal>
      )
    })

    flush()

    const dialog = document.querySelector('[role="alertdialog"]')
    const labelledBy = dialog?.getAttribute('aria-labelledby') ?? ''

    expect(document.getElementById(labelledBy)?.textContent).toBe('Swap for Camille?')
    expect(dialog?.textContent).toContain('Accept')
  })
})

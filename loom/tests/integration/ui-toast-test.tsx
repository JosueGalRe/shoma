import { flush } from 'solid-js'

import { ToastProvider } from '@shoma/ui/toast'
import { useToast } from '@shoma/ui/use-toast'
import { cleanup, fireEvent, render, waitFor } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ToastOptions } from '@shoma/ui/use-toast'

function Trigger(props: { options: ToastOptions }) {
  const toast = useToast()

  return (
    <button
      type="button"
      onClick={() => {
        toast.add(props.options)
      }}
    >
      show
    </button>
  )
}

async function showToast(options: ToastOptions) {
  const view = render(() => {
    return (
      <ToastProvider closeLabel="Close">
        <Trigger options={options} />
      </ToastProvider>
    )
  })

  const trigger = view.container.querySelector('button')

  if (!trigger) {
    throw new Error('Trigger button did not render')
  }

  fireEvent.click(trigger)
  flush()

  await waitFor(() => {
    expect(document.body.textContent).toContain(options.title)
  })
}

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Toast', () => {
  it('announces the title with a named close button', async () => {
    await showToast({ title: 'Champion Locked', type: 'success' })

    expect(document.body.textContent).toContain('Champion Locked')
    expect(document.querySelector('button[aria-label="Close"]')).not.toBeNull()
    // The trigger and the close button: no empty action button without an action
    expect(document.querySelectorAll('button')).toHaveLength(2)
  })

  it('renders the action only when given, and runs it', async () => {
    const onClick = vi.fn()

    await showToast({ action: { label: 'Retry', onClick }, title: 'Could not send the invite', type: 'error' })

    const action = [...document.querySelectorAll('button')].find((button) => {
      return button.textContent === 'Retry'
    })

    if (!action) {
      throw new Error('Toast did not render the action button')
    }

    fireEvent.click(action)
    flush()

    expect(onClick).toHaveBeenCalledOnce()
  })
})

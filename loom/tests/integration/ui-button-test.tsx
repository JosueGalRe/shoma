import { flush } from 'solid-js'

import { Button } from '@shoma/ui/button'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ButtonProps } from '@shoma/ui/button'

function renderButton(buttonProps: ButtonProps) {
  const view = render(() => {
    return <Button {...buttonProps} />
  })
  const button = view.container.querySelector('button')

  if (!button) {
    throw new Error('Button did not render a <button>')
  }

  return button
}

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Button', () => {
  it('renders a native button that does not submit forms', () => {
    const onClick = vi.fn()
    const button = renderButton({ children: 'Confirm', onClick })

    expect(button.type).toBe('button')

    fireEvent.click(button)
    flush()

    expect(onClick).toHaveBeenCalledOnce()
  })

  it('ignores clicks when disabled and swaps to the disabled styles', () => {
    const onClick = vi.fn()
    const enabled = renderButton({ children: 'Next' }).className

    cleanup()

    const button = renderButton({ children: 'Next', disabled: true, onClick })

    expect(button.disabled).toBe(true)
    expect(button.hasAttribute('data-disabled')).toBe(true)
    expect(button.className).not.toBe(enabled)

    fireEvent.click(button)
    flush()

    expect(onClick).not.toHaveBeenCalled()
  })

  it('stays focusable with aria-disabled when not natively disabled', () => {
    const button = renderButton({ 'aria-disabled': 'true', children: 'In queue' })

    expect(button.disabled).toBe(false)
    expect(button.getAttribute('aria-disabled')).toBe('true')

    button.focus()

    expect(document.activeElement).toBe(button)
  })
})

import { IconButton } from '@shoma/ui/icon-button'
import { cleanup, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(() => {
  cleanup()
})

describe('@shoma/ui IconButton', () => {
  it('renders a native button named by its aria-label', () => {
    const view = render(() => {
      return (
        <IconButton aria-label="Back">
          <svg aria-hidden="true" />
        </IconButton>
      )
    })

    const button = view.container.querySelector('button')

    expect(button?.getAttribute('aria-label')).toBe('Back')
    expect(button?.type).toBe('button')
  })

  it('does not compile without an accessible name', () => {
    const view = render(() => {
      // @ts-expect-error -- icon-only buttons must pass aria-label
      return <IconButton>{null}</IconButton>
    })

    expect(view.container.querySelector('button')).not.toBeNull()
  })
})

import { Loader } from '@shoma/ui/loader'
import { ScreenBackground } from '@shoma/ui/screen-background'
import { cleanup, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Loader and ScreenBackground', () => {
  it('names the loader for screen readers', () => {
    const view = render(() => {
      return <Loader aria-label="Connecting" />
    })

    expect(view.container.querySelector('[role="progressbar"]')?.getAttribute('aria-label')).toBe('Connecting')
  })

  it('keeps the background out of the accessibility tree', () => {
    const view = render(() => {
      return <ScreenBackground image="map.jpg" />
    })

    expect(view.container.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
  })
})

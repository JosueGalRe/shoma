import { Stepper } from '@shoma/ui/stepper'
import { cleanup, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Stepper', () => {
  it('reports the current step as a progress bar', () => {
    const view = render(() => {
      return <Stepper aria-label="Create lobby" aria-valuetext="Step 2 of 3" step={2} />
    })

    const bar = view.container.querySelector('[role="progressbar"]')

    expect(bar?.getAttribute('aria-label')).toBe('Create lobby')
    expect(bar?.getAttribute('aria-valuenow')).toBe('2')
    expect(bar?.getAttribute('aria-valuemax')).toBe('3')
    expect(bar?.getAttribute('aria-valuetext')).toBe('Step 2 of 3')
  })
})

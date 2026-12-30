import { Select } from '@shoma/ui/select'
import { cleanup, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it } from 'vitest'

import type { SelectProps } from '@shoma/ui/select'

const options = [
  { label: 'Blind Pick', value: 'blind-pick' },
  { label: 'Draft Mode', value: 'draft' },
]

function renderSelect(selectProps: Pick<SelectProps, 'placeholder' | 'value'> & { label: string }) {
  const view = render(() => {
    return <Select {...selectProps} options={options} onValueChange={() => {}} />
  })
  const trigger = view.container.querySelector('button')

  if (!trigger) {
    throw new Error('Select did not render its trigger')
  }

  return trigger
}

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Select', () => {
  it('shows the selected option label in a trigger named by the label', () => {
    const trigger = renderSelect({ label: 'Game type', value: 'draft' })
    const labelledBy = trigger.getAttribute('aria-labelledby') ?? ''

    expect(trigger.textContent).toContain('Draft Mode')

    expect(
      labelledBy.split(' ').some((id) => {
        return document.getElementById(id)?.textContent === 'Game type'
      }),
    ).toBe(true)
  })

  it('shows the placeholder without a value', () => {
    const trigger = renderSelect({ label: 'Team size', placeholder: 'Pick one', value: null })

    expect(trigger.textContent).toContain('Pick one')
  })
})

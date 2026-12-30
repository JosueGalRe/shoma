import { OtpField } from '@shoma/ui/otp-field'
import { cleanup, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it } from 'vitest'

import type { OtpFieldProps } from '@shoma/ui/otp-field'

function renderField(fieldProps: OtpFieldProps) {
  return render(() => {
    return <OtpField {...fieldProps} />
  })
}

afterEach(() => {
  cleanup()
})

describe('@shoma/ui OtpField', () => {
  it('renders one visual slot per character and names the input by its label', () => {
    const view = renderField({ label: 'Code', length: 6 })
    const input = view.getByLabelText('Code')
    const slots = view.container.querySelectorAll('span[aria-hidden="true"]')

    expect(input).toBeInstanceOf(HTMLInputElement)
    expect(slots).toHaveLength(6)
  })

  it('marks the input invalid and shows the error', () => {
    const view = renderField({ error: 'Invalid code', label: 'Code', length: 6, value: '124155' })
    const input = view.getByLabelText('Code')

    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(view.container.textContent).toContain('Invalid code')
  })

  it('does not compile without a label', () => {
    const view = render(() => {
      // @ts-expect-error -- the slots need a label or aria-labelledby
      return <OtpField length={6} />
    })

    expect(view.container.querySelector('input')).not.toBeNull()
  })
})

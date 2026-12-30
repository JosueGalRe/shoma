import { flush } from 'solid-js'

import { Checkbox } from '@shoma/ui/checkbox'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { Switch } from '@shoma/ui/switch'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  cleanup()
})

describe('@shoma/ui form controls', () => {
  it('selects a radio from its label', () => {
    const onValueChange = vi.fn()
    const view = render(() => {
      return (
        <RadioGroup aria-label="Sort" value="status" onValueChange={onValueChange}>
          <Radio label="Sort Alphabetically" value="alphabetically" />

          <Radio label="Sort by Status" value="status" />
        </RadioGroup>
      )
    })

    const selected = view.getByRole('radio', { name: 'Sort by Status' })

    expect(selected instanceof HTMLInputElement && selected.checked).toBe(true)

    fireEvent.click(view.getByText('Sort Alphabetically'))
    flush()

    expect(onValueChange).toHaveBeenCalledWith('alphabetically')
  })

  it('toggles a checkbox from its label', () => {
    const onCheckedChange = vi.fn()
    const view = render(() => {
      return <Checkbox checked={false} label="Group Offline" onCheckedChange={onCheckedChange} />
    })

    fireEvent.click(view.getByText('Group Offline'))
    flush()

    expect(onCheckedChange).toHaveBeenCalledWith(true)
  })

  it('exposes the switch with its name and state', () => {
    const onCheckedChange = vi.fn()
    const view = render(() => {
      return <Switch aria-label="Open party" checked={false} onCheckedChange={onCheckedChange} />
    })
    const control = view.getByRole('switch', { name: 'Open party' })

    expect(control.getAttribute('aria-label')).toBe('Open party')
    expect(control instanceof HTMLInputElement && control.checked).toBe(false)

    fireEvent.click(control)
    flush()

    expect(onCheckedChange).toHaveBeenCalledWith(true)
  })
})

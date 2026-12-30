import { render } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'

import { expect, test, vi } from 'vitest'

import { UpdatePrompt } from '@/components/update-prompt'
import { i18n } from '@/i18n'

test('locks both actions during activation and offers another attempt after failure', async () => {
  await i18n.changeLanguage('en')

  const [pending, setPending] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const dismiss = vi.fn()
  const update = vi.fn(() => {
    setPending(true)
  })
  const dispose = render(() => {
    return <UpdatePrompt open failed={failed()} loadError={false} updating={pending()} onDismiss={dismiss} onUpdate={update} />
  }, document.createElement('div'))

  try {
    flush()

    const [primary, later] = document.querySelectorAll<HTMLButtonElement>('[role=alertdialog] button')

    expect(primary.textContent).toBe('Update Now')
    primary.click()
    flush()
    expect(primary.textContent).toBe('Updating…')
    expect(primary.disabled).toBe(true)
    expect(later.disabled).toBe(true)
    later.click()
    expect(dismiss).not.toHaveBeenCalled()
    setPending(false)
    setFailed(true)
    flush()
    expect(document.querySelector('[role=status]')?.textContent).toContain("The update didn't finish")
    expect(later.disabled).toBe(false)
    primary.click()
    expect(update).toHaveBeenCalledTimes(2)
  } finally {
    dispose()
  }
})

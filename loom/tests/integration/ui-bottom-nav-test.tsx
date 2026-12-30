import { flush } from 'solid-js'

import { BottomNav, BottomNavTab } from '@shoma/ui/bottom-nav'
import { Tabs, TabsPanel } from '@shoma/ui/tabs'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(() => {
  cleanup()
})

describe('@shoma/ui BottomNav', () => {
  it('switches the section with the selected tab', () => {
    const view = render(() => {
      return (
        <Tabs defaultValue="champion">
          <TabsPanel value="champion">Champion grid</TabsPanel>

          <TabsPanel value="spell">Spell picker</TabsPanel>

          <BottomNav aria-label="Champ select">
            <BottomNavTab icon={null} value="champion">
              Champion
            </BottomNavTab>

            <BottomNavTab icon={null} value="spell">
              Spell
            </BottomNavTab>
          </BottomNav>
        </Tabs>
      )
    })

    const spell = view.getByRole('tab', { name: 'Spell' })

    expect(view.container.querySelector('[role="tablist"]')?.getAttribute('aria-label')).toBe('Champ select')

    fireEvent.click(spell)
    flush()

    expect(spell.getAttribute('aria-selected')).toBe('true')
    expect(view.container.querySelector('[role="tabpanel"]:not([hidden])')?.textContent).toBe('Spell picker')
  })
})

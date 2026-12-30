import { flush } from 'solid-js'

import { Tab, Tabs, TabsList, TabsPanel } from '@shoma/ui/tabs'
import { cleanup, fireEvent, render } from '@solidjs/testing-library'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(() => {
  cleanup()
})

describe('@shoma/ui Tabs', () => {
  it('switches the panel with the selected tab', () => {
    const view = render(() => {
      return (
        <Tabs defaultValue="champion">
          <TabsList>
            <Tab value="champion">Champion</Tab>

            <Tab value="cosmetics">Cosmetics</Tab>
          </TabsList>

          <TabsPanel value="champion">Champion grid</TabsPanel>

          <TabsPanel value="cosmetics">Skins and wards</TabsPanel>
        </Tabs>
      )
    })

    const tabs = [...view.container.querySelectorAll<HTMLElement>('[role="tab"]')]
    const visiblePanel = () => {
      return view.container.querySelector('[role="tabpanel"]:not([hidden])')?.textContent
    }

    expect(
      tabs.map((tab) => {
        return tab.getAttribute('aria-selected')
      }),
    ).toEqual(['true', 'false'])

    expect(visiblePanel()).toBe('Champion grid')

    const [, cosmeticsTab] = tabs

    if (!cosmeticsTab) {
      throw new Error('Tabs did not render the second tab')
    }

    fireEvent.click(cosmeticsTab)
    flush()

    expect(cosmeticsTab.getAttribute('aria-selected')).toBe('true')
    expect(visiblePanel()).toBe('Skins and wards')
  })
})

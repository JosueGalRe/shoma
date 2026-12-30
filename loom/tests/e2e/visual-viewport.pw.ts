import { expect, test } from '@playwright/test'

import type { Locator, Page } from '@playwright/test'

// The keyboard changes only the visual viewport. Resizing the page would also trigger layout media queries.
async function setVisualHeight(page: Page, height: number) {
  await page.evaluate((value) => {
    const viewport = window.visualViewport

    if (!viewport) {
      throw new Error('Missing visual viewport')
    }

    Object.defineProperty(viewport, 'height', { configurable: true, value })
    viewport.dispatchEvent(new Event('resize'))
  }, height)
}

function bottomEdge(locator: Locator) {
  return locator.evaluate((element) => {
    return Math.round(element.getBoundingClientRect().bottom)
  })
}

test('champ select gives scrolling to the screen only while the keyboard leaves 500px or less', async ({ page }) => {
  await page.goto('/?sim')
  await expect(page.getByRole('button', { name: /create new lobby/i })).toBeVisible()
  await page.evaluate(() => {
    window.__shomaSim?.world.jumpToChampSelect('ban')
  })

  const field = page.getByLabel('Search champions', { exact: true })
  const foot = page.locator('[data-sections]')
  const screen = foot.locator('..')
  const panel = page.getByRole('tabpanel').filter({ has: field })
  const height = await page.evaluate(() => {
    return window.innerHeight
  })

  await field.focus()
  await setVisualHeight(page, 500)
  await expect(foot).toHaveCSS('position', 'sticky')
  await expect(screen).toHaveCSS('overflow-y', 'auto')
  await expect(panel).toHaveCSS('flex-shrink', '0')
  await expect(field).toBeInViewport()
  expect(await bottomEdge(foot)).toBe(500)

  await setVisualHeight(page, 501)
  await expect(foot).toHaveCSS('position', 'static')
  await expect(screen).toHaveCSS('overflow-y', 'visible')
  await expect(panel).toHaveCSS('flex-shrink', '1')

  await setVisualHeight(page, height)
  await expect(page.locator('body')).toHaveCSS('height', `${height}px`)
  expect(await bottomEdge(foot)).toBe(height)
  await expect(field).toBeFocused()
})

test('Social follows the visual viewport while search stays focused', async ({ page }) => {
  await page.goto('/?sim')

  const height = await page.evaluate(() => {
    return window.innerHeight
  })

  if ((page.viewportSize()?.width ?? 0) < 740) {
    await page.getByRole('button', { name: /open social/i }).click()
  }

  const social = page.locator('[data-social]')
  const field = social.getByLabel('Search', { exact: true })

  await field.focus()
  await setVisualHeight(page, 557)
  await expect(social).toHaveCSS('height', '557px')
  await setVisualHeight(page, height)
  await expect(social).toHaveCSS('height', `${height}px`)
  await expect(field).toBeFocused()
})

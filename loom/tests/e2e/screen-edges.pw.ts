import { expect, test } from '@playwright/test'

import type { Page } from '@playwright/test'

const insets = { bottom: 34, top: 59 }

async function openLobby(page: Page) {
  await page.goto('/?sim')
  await expect(page.getByRole('button', { name: /create new lobby/i })).toBeVisible()
  await page.evaluate(async () => {
    await window.__shomaSim?.world.request('POST', '/lol-lobby/v2/lobby', { queueId: 450 })
  })
  await expect(page.getByRole('button', { name: /find match/i })).toBeVisible()
}

test('the mobile lobby blends the banner and action bar into the system bars', async ({ page }) => {
  await page.setViewportSize({ height: 844, width: 390 })
  await openLobby(page)

  // Stress the fade with a tall footer and bright cloth independent of remote artwork.
  await page.addStyleTag({ content: 'footer { min-height: 240px }' })
  const banner = page.getByRole('region', { name: 'Members' }).locator(':scope > [aria-hidden] > img')
  await banner.evaluate((image) => {
    image.setAttribute('style', 'background: gold; height: 900px; object-position: 0 900px')
  })

  const screenshot = await page.screenshot({ animations: 'disabled', scale: 'css' })
  const edges = await page.evaluate(async (png) => {
    const image = new Image()
    image.src = `data:image/png;base64,${png}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Missing canvas context')
    }
    context.drawImage(image, 0, 0)

    const rows = [0, image.height - 1].map((y) => {
      const { data } = context.getImageData(0, y, image.width, 1)
      return data.every((value, index) => {
        return value === [1, 10, 19, 255][index % 4]
      })
    })
    return { rows, topRed: context.getImageData(195, 12, 1, 1).data[0] }
  }, screenshot.toString('base64'))
  expect(edges.rows).toEqual([true, true])
  expect(edges.topRed).toBeLessThan(12)
})

test('the lobby and invite sheet keep actions between the status bar and home indicator', async ({ page }) => {
  await page.setViewportSize({ height: 844, width: 390 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const session = await page.context().newCDPSession(page)
  const left = 32
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { ...insets, left } })
  await openLobby(page)

  const social = page.getByRole('button', { name: /open social/i })
  expect((await social.boundingBox())?.y).toBeGreaterThanOrEqual(insets.top)
  // The outer slots of the party carousel can be offscreen.
  await page.getByRole('button', { name: /invite player/i }).nth(1).click()
  const send = page.getByRole('button', { name: /send invites/i })
  await expect(send).toBeInViewport({ ratio: 1 })
  const close = await page.getByRole('button', { name: 'Close', exact: true }).boundingBox()
  expect(close?.x).toBeGreaterThanOrEqual(left)
  expect(close?.y).toBeGreaterThanOrEqual(insets.top)
  const clearance = await send.evaluate((element) => {
    return window.innerHeight - element.getBoundingClientRect().bottom
  })
  expect(clearance).toBeGreaterThanOrEqual(insets.bottom)
})

test('Match Found stays scrollable inside a short safe area', async ({ page }) => {
  await page.setViewportSize({ height: 844, width: 390 })
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets })
  await openLobby(page)
  await page.getByRole('button', { name: /find match/i }).click()
  await expect(page.getByRole('button', { name: /quit/i })).toBeVisible()
  await page.evaluate(() => {
    window.__shomaSim?.world.popMatch()
  })

  const dialog = page.getByRole('alertdialog', { name: /match found/i })
  await expect(dialog).toBeVisible()
  await page.setViewportSize({ height: 420, width: 390 })
  await expect(page.locator('body')).toHaveCSS('height', '420px')
  const bounds = await dialog.evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect()
    return { bottom, top }
  })
  expect(bounds.top).toBeGreaterThanOrEqual(insets.top)
  expect(bounds.bottom).toBeLessThanOrEqual(420 - insets.bottom)
  await dialog.getByRole('button', { name: 'Decline' }).click()
  await expect(dialog).toBeHidden()
})

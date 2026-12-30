import { expect, test } from '@playwright/test'

for (const [width, height] of [[360, 640], [375, 667]]) {
  test(`Install preserves the pairing layout at ${width}×${height}`, async ({ page }) => {
    await page.setViewportSize({ height, width })
    await page.goto('/?code=012345')

    const code = page.locator('input[inputmode="numeric"]')
    const build = page.getByRole('link', { name: /^Build / })
    const install = page.locator('footer button')

    await expect(code).toHaveValue('012345')
    await expect(install).toBeHidden()
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    const fieldBox = await code.boundingBox()
    const buildBox = await build.boundingBox()

    await page.evaluate(() => {
      window.dispatchEvent(
        Object.assign(new Event('beforeinstallprompt'), {
          prompt: () => {
            return Promise.resolve()
          },
          userChoice: Promise.resolve({ outcome: 'dismissed' }),
        }),
      )
    })

    await expect(install).toBeVisible()
    await expect(install).toBeInViewport({ ratio: 1 })
    await expect(build).toBeInViewport({ ratio: 1 })
    expect(await code.boundingBox()).toEqual(fieldBox)
    expect(await build.boundingBox()).toEqual(buildBox)

    await install.click()
    await expect(install).toBeHidden()
    expect(await code.boundingBox()).toEqual(fieldBox)
  })
}

test('the Build link uses the high-contrast secondary text color', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: /^Build / })).toHaveCSS('color', 'rgba(255, 255, 255, 0.6)')
})

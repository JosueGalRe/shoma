import { expect, test } from '@playwright/test'

import type { Page } from '@playwright/test'

interface SimGlobal {
  world: {
    jumpToChampSelect: (target: 'ban' | 'finalization' | 'pick' | 'planning') => void
    popMatch: () => void
    request: (method: string, path: string, body?: unknown) => Promise<unknown>
  }
}

declare global {
  interface Window {
    __shomaSim?: SimGlobal
  }
}

const DOCKED_MIN_WIDTH = 740
const SOLID_DIAGNOSTIC_WARNING = /^\[[A-Z][A-Z0-9_]+\]/

function collectRuntimeErrors(page: Page): string[] {
  const errors: string[] = []

  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text())
    } else if (message.type() === 'warning' && SOLID_DIAGNOSTIC_WARNING.test(message.text())) {
      errors.push(message.text())
    }
  })

  page.on('pageerror', (error) => {
    errors.push(error.message)
  })

  return errors
}

test('landing page loads at / without errors', async ({ page }) => {
  const errors = collectRuntimeErrors(page)

  await page.goto('/')

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Sho’ma' })).toBeVisible()
  expect(errors).toEqual([])
})

test('simulated connected session navigates screens and handles Back while keeping pathname at /', async ({ page }) => {
  const errors = collectRuntimeErrors(page)

  await page.goto('/?sim')
  await expect(page.getByRole('button', { name: /create new lobby/i })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')

  // Push Create Lobby onto the internal navigation state machine and pop via browser Back
  await page.getByRole('button', { name: /create new lobby/i }).click()
  await expect(page.getByRole('heading', { name: /select category/i })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')

  await page.goBack()
  await expect(page.getByRole('button', { name: /create new lobby/i })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')
  expect(errors).toEqual([])
})

test('social adapts to viewport width and closes via Back on narrow viewports', async ({ page }) => {
  const errors = collectRuntimeErrors(page)
  const viewportWidth = page.viewportSize()?.width ?? 0

  await page.goto('/?sim')
  await expect(page.getByRole('button', { name: /create new lobby/i })).toBeVisible()

  if (viewportWidth >= DOCKED_MIN_WIDTH) {
    await expect(page.locator('[data-social="docked"]')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Social' })).toBeVisible()
  } else {
    await page.getByRole('button', { name: /open social/i }).click()
    await expect(page.locator('[data-social="over"]')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Social' })).toBeVisible()
    expect(new URL(page.url()).pathname).toBe('/')

    await page.goBack()
    await expect(page.locator('[data-social="over"]')).toBeHidden()
    await expect(page.getByRole('button', { name: /create new lobby/i })).toBeVisible()
  }

  expect(errors).toEqual([])
})

test('champ select renders picks and switches to the rune tab in simulated mode', async ({ page }) => {
  const errors = collectRuntimeErrors(page)

  await page.goto('/?sim')
  await expect(page.getByRole('button', { name: /create new lobby/i })).toBeVisible()

  await page.waitForFunction(() => {
    return typeof window.__shomaSim?.world.jumpToChampSelect === 'function'
  })

  await page.evaluate(() => {
    window.__shomaSim?.world.jumpToChampSelect('pick')
  })

  const picksTab = page.getByRole('tab', { name: 'Picks' })
  const runeTab = page.getByRole('tab', { name: 'Rune' })

  await picksTab.click()
  await expect(picksTab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: 'Picks' }).getByRole('button', { name: 'Spell 1' })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')

  await runeTab.click()
  await expect(runeTab).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: 'Rune' }).getByRole('heading', { name: 'Select runes' })).toBeVisible()
  expect(errors).toEqual([])
})

async function startMatchmaking(page: Page) {
  await page.goto('/?sim')
  await expect(page.getByRole('button', { name: /create new lobby/i })).toBeVisible()

  await page.waitForFunction(() => {
    return typeof window.__shomaSim?.world.request === 'function'
  })

  await page.evaluate(async () => {
    await window.__shomaSim?.world.request('POST', '/lol-lobby/v2/lobby', { queueId: 450 })
  })

  const findMatch = page.getByRole('button', { name: /find match/i })

  await expect(findMatch).toBeEnabled()
  await findMatch.click()
  await expect(page.getByRole('button', { name: /quit/i })).toBeVisible()

  return findMatch
}

test('lobby queue search toggles cleanly without Solid reactivity warnings', async ({ page }) => {
  const errors = collectRuntimeErrors(page)
  const findMatch = await startMatchmaking(page)

  await page.getByRole('button', { name: /quit/i }).click()

  await expect(findMatch).toBeEnabled()
  expect(errors).toEqual([])
})

test('accepting a match closes the ready check and opens champ select', async ({ page }) => {
  const errors = collectRuntimeErrors(page)

  await startMatchmaking(page)

  await page.evaluate(() => {
    window.__shomaSim?.world.popMatch()
  })

  const readyCheck = page.getByRole('alertdialog', { name: /match found/i })

  await expect(readyCheck).toBeVisible()
  await readyCheck.getByRole('button', { exact: true, name: 'Accept' }).click()

  await expect(page.getByRole('tab', { name: 'Picks' })).toBeVisible({ timeout: 10_000 })
  await expect(readyCheck).toBeHidden()
  expect(errors).toEqual([])
})

test('ui-kit dev catalog renders without runtime errors', async ({ page }) => {
  const errors = collectRuntimeErrors(page)

  await page.goto('/ui-kit.html')

  await expect(page.getByRole('heading', { level: 1, name: '@shoma/ui' })).toBeVisible()
  await expect(page.getByRole('heading', { exact: true, level: 2, name: 'Button' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'BottomSheet' })).toBeVisible()
  expect(errors).toEqual([])
})

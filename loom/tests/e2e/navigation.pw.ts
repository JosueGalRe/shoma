import { expect, test } from '@playwright/test'

test('landing page loads at / without errors', async ({ page }) => {
  const errors: string[] = []

  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text())
    }
  })

  page.on('pageerror', (error) => {
    errors.push(error.message)
  })

  await page.goto('/')

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Sho’ma' })).toBeVisible()
  expect(errors).toEqual([])
})

test('simulated connected session navigates screens and handles Back while keeping pathname at /', async ({ page }) => {
  const errors: string[] = []

  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text())
    }
  })

  page.on('pageerror', (error) => {
    errors.push(error.message)
  })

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

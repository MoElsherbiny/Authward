import { expect, test } from '@playwright/test'

const password = 'correct horse battery'

// The real sign-up and sign-in screens from @authward/react-ui, in Chromium, Firefox and
// WebKit (Safari's engine), against the Next.js example.
test('signs up and signs in through the hosted screens', async ({ page, context }, testInfo) => {
  const email = `ui-${testInfo.project.name}-${Date.now()}@example.com`

  // Signed out, the home page sends you to sign in.
  await page.goto('/')
  await expect(page).toHaveURL(/\/auth\/sign-in/)

  // Create an account with the form, using only labels a screen reader would announce.
  await page.goto('/auth/sign-up')
  await page.getByLabel('Name', { exact: true }).fill('Ada')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Hello Ada' })).toBeVisible()

  // The session cookie is out of reach of page scripts and not sent cross-site.
  const session = (await context.cookies()).find((cookie) => cookie.name.endsWith('session_token'))
  expect(session?.httpOnly).toBe(true)
  expect(session?.sameSite).toBe('Lax')
  expect(await page.evaluate(() => document.cookie)).not.toContain('session_token')

  // Signed out again, sign in with the same account from the keyboard.
  await context.clearCookies()
  await page.goto('/auth/sign-in')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Password', { exact: true }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Hello Ada' })).toBeVisible()
})

test('shows an error for a wrong password and keeps you signed out', async ({ page }, testInfo) => {
  await page.goto('/auth/sign-in')
  const email = `nobody-${testInfo.project.name}-${Date.now()}@example.com`
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill('not the password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  // Next.js has an alert region of its own, so look inside the form.
  const form = page.getByRole('region', { name: 'Sign in' })
  await expect(form.getByRole('alert').filter({ hasText: /\w/ })).toBeVisible()
  await expect(page).toHaveURL(/\/auth\/sign-in/)
})

test('sends signed-out people back to the settings they asked for', async ({ page }, testInfo) => {
  const email = `settings-${testInfo.project.name}-${Date.now()}@example.com`
  await page.goto('/auth/account')
  await expect(page).toHaveURL(/\/auth\/sign-in\?next=/)

  // The link to sign up keeps the address to come back to.
  await page.getByRole('link', { name: /create one|sign up|create an account/i }).click()
  await page.getByLabel('Name', { exact: true }).fill('Grace')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/auth\/account/)

  // Only what this server has on: a password to change and passkeys, but no API keys.
  await expect(page.locator('[data-step="password"]')).toBeVisible()
  await expect(page.locator('[data-step="sessions"]')).toBeVisible()
  await expect(page.locator('[data-step="passkeys"]')).toBeVisible()
  await expect(page.locator('[data-step="api-keys"]')).toHaveCount(0)

  // Signed in, the sign-in page has nothing to ask, unless the address says to ask again.
  await page.goto('/auth/sign-in')
  await expect(page.getByRole('heading', { name: 'Hello Grace' })).toBeVisible()
  await page.goto('/auth/sign-in?prompt=login')
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
})

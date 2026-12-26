import { createHmac } from 'node:crypto'
import { expect, type Page, test } from '@playwright/test'

const password = 'correct horse battery'

/** Makes an account through the sign-up screen and lands on the settings. */
async function signUp(page: Page, name: string, project: string): Promise<string> {
  const email = `${name.toLowerCase()}-${project}-${Date.now()}@example.com`
  await page.goto('/auth/sign-up?next=/auth/account')
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/auth\/account/)
  return email
}

/** The code an authenticator app shows for a base32 secret (RFC 6238), `steps` from now. */
function totp(secret: string, steps = 0): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = [...secret.replace(/[^A-Z2-7]/g, '')]
    .map((char) => alphabet.indexOf(char).toString(2).padStart(5, '0'))
    .join('')
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + steps))
  const hash = createHmac('sha1', key).update(counter).digest()
  const offset = (hash.at(-1) ?? 0) & 15
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

test('adds a passkey and signs in with it', async ({ page, context, browserName }, testInfo) => {
  test.skip(browserName !== 'chromium', 'Only Chromium has a virtual authenticator.')
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      // Turned on for each step, so autofill can't answer on its own.
      automaticPresenceSimulation: false,
    },
  })
  const touch = (enabled: boolean) =>
    cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled })
  await signUp(page, 'Joan', testInfo.project.name)

  // Add a passkey in the settings.
  await touch(true)
  await page
    .locator('[data-step="passkeys"]')
    .getByRole('button', { name: 'Add a passkey' })
    .click()
  await expect(page.getByText('Your passkey is added.')).toBeVisible()
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
  expect(credentials).toHaveLength(1)

  // Signed out, the email field's autofill offers the passkey, and that alone signs in.
  await context.clearCookies()
  await page.goto('/auth/sign-in')
  await expect(page.getByRole('heading', { name: 'Hello Joan' })).toBeVisible()

  // The button does the same for someone who passes the autofill by.
  await touch(false)
  await context.clearCookies()
  await page.goto('/auth/sign-in')
  const button = page.getByRole('button', { name: 'Use a passkey' })
  await expect(button).toBeVisible()
  await touch(true)
  await button.click()
  await expect(page.getByRole('heading', { name: 'Hello Joan' })).toBeVisible()
})

test('turns on two-step verification and asks for the code', async ({
  page,
  context,
}, testInfo) => {
  const email = await signUp(page, 'Hedy', testInfo.project.name)
  // Turn it on in the settings: password, setup key, first code, backup codes.
  await page.getByRole('button', { name: 'Turn on' }).click()
  await page.locator('[data-step="enable"]').getByLabel('Password', { exact: true }).fill(password)
  await page.locator('[data-step="enable"]').locator('button[type="submit"]').click()
  const scan = page.locator('[data-step="scan"]')
  const secret = await scan.locator('.ag-secret').innerText()
  await scan.locator('input[name="code"]').fill(totp(secret))
  await scan.locator('button[type="submit"]').click()
  await expect(page.locator('[data-step="backup"] li')).toHaveCount(10)

  await context.clearCookies()
  await page.goto('/auth/sign-in')
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  // The password alone is not enough, and neither is a wrong code.
  const challenge = page.getByRole('region', { name: 'Two-step verification' })
  await challenge.getByRole('textbox').fill('000000')
  await challenge.getByRole('button', { name: 'Verify' }).click()
  await expect(challenge.getByRole('alert').filter({ hasText: /\w/ })).toBeVisible()
  // The next step's code: the one used to set up can't be used twice.
  await challenge.getByRole('textbox').fill(totp(secret, 1))
  await challenge.getByRole('button', { name: 'Verify' }).click()
  await expect(page.getByRole('heading', { name: 'Hello Hedy' })).toBeVisible()
})

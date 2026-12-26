import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { logFile } from '../apps'

const password = 'correct horse battery'

/** Finds the link a starter printed instead of sending an email. */
function linkFor(app: string, email: string): string | undefined {
  const line = readFileSync(logFile(app), 'utf8')
    .split(/\r?\n/)
    .findLast((text) => text.includes(`Email to ${email}: `))
  return line && /https?:\S+/.exec(line)?.[0]
}

test('sign-up, the emailed link, sign-in, a custom field and sign-out', async ({
  request,
}, testInfo) => {
  const app = testInfo.project.name
  const email = `ada-${Date.now()}@example.com`

  // Signed out, the home page sends you to sign in, and that page exists.
  const anonymous = await request.get('/', { maxRedirects: 0 })
  expect([302, 307]).toContain(anonymous.status())
  expect((await request.get('/sign-in')).status()).toBe(200)

  // A new account can't sign in before its address is confirmed.
  const account = { email, password, name: 'Ada', company: 'Analytical <Engines>' }
  expect((await request.post('/api/auth/sign-up/email', { data: account })).status()).toBe(200)
  const early = await request.post('/api/auth/sign-in/email', { data: { email, password } })
  expect(early.status()).toBe(403)

  await expect.poll(() => linkFor(app, email)).toBeTruthy()
  expect((await request.get(linkFor(app, email) ?? '')).status()).toBeLessThan(400)
  await expect(
    await request.post('/api/auth/sign-in/email', { data: { email, password } }),
  ).toBeOK()

  // The custom field reached the database and comes back with the session, escaped in HTML.
  const session = await (await request.get('/api/auth/get-session')).json()
  expect(session.user.company).toBe('Analytical <Engines>')
  const home = await (await request.get('/')).text()
  expect(home).toContain('Ada')
  expect(home).not.toContain('<Engines>')

  expect((await request.post('/api/auth/sign-out', { data: {} })).status()).toBe(200)
  expect((await request.get('/', { maxRedirects: 0 })).status()).not.toBe(200)
})

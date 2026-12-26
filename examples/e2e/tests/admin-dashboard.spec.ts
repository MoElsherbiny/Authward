import { createHmac } from 'node:crypto'
import { expect, test } from '@playwright/test'

const password = 'correct horse battery'
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

const STEP_MS = 30_000
/** Guard against the 30-second TOTP window rolling over between confirm and step-up. */
const ROLLOVER_MARGIN_MS = 3_000

/** Waits briefly when wall-clock time is within `ROLLOVER_MARGIN_MS` of a 30s TOTP boundary. */
async function anchorTotpTime(): Promise<number> {
  const now = Date.now()
  const remaining = STEP_MS - (now % STEP_MS)
  if (remaining < ROLLOVER_MARGIN_MS) {
    await new Promise((resolve) => setTimeout(resolve, remaining + 100))
    return Date.now()
  }
  return now
}

/** An authenticator code for a base32 key, `steps` time steps from `nowMs`. */
function totp(base32: string, steps = 0, nowMs = Date.now()): string {
  let bits = ''
  for (const char of base32.replace(/=+$/, '').toUpperCase())
    bits += ALPHABET.indexOf(char).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g)?.map((byte) => Number.parseInt(byte, 2)) ?? [])
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(nowMs / STEP_MS) + steps))
  const digest = createHmac('sha1', key).update(counter).digest()
  const offset = (digest.at(-1) ?? 0) & 0xf
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

const tokenIn = (page: string) => /name="token" value="([^"]+)"/.exec(page)?.[1] ?? ''

// Only the Hono example mounts the dashboard and seeds demo data.
test('the admin dashboard: second factor, seeded data and an audited ban', async ({
  request,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'hono', 'Only the Hono example has the dashboard.')

  // Signed out, the dashboard asks you to sign in.
  expect((await request.get('/auth-admin')).status()).toBe(401)

  // The seeded admin signs in and turns on an authenticator app.
  const email = 'admin@example.com'
  expect((await request.post('/api/auth/sign-in/email', { data: { email, password } })).ok()).toBe(
    true,
  )
  const enabled = await request.post('/api/auth/two-factor/enable', { data: { password } })
  const key = new URL((await enabled.json()).totpURI).searchParams.get('secret') ?? ''
  const now = await anchorTotpTime()
  await request.post('/api/auth/two-factor/confirm', { data: { code: totp(key, 0, now) } })

  // The dashboard asks for a second factor, then opens.
  const gate = await request.get('/auth-admin')
  expect(gate.status()).toBe(403)
  await request.post('/auth-admin/actions/step-up', {
    form: { token: tokenIn(await gate.text()), code: totp(key, 1, now) },
  })
  const home = await request.get('/auth-admin')
  expect(home.status()).toBe(200)
  const token = tokenIn(await home.text())

  // The seeded organization and API key are listed.
  expect(await (await request.get('/auth-admin/organizations')).text()).toContain('Compiler Club')
  expect(await (await request.get('/auth-admin/api-keys')).text()).toContain('Nightly build')

  // Banning a user from the dashboard lands in the audit log.
  const users = await (await request.get('/auth-admin/users?q=grace')).text()
  const userId = /\/auth-admin\/users\/([^"?]+)"/.exec(users)?.[1] ?? ''
  const banned = await request.post('/auth-admin/actions/ban', {
    form: { token, userId, length: '3600' },
    maxRedirects: 0,
  })
  expect(banned.headers().location).toContain('done=banned')
  const audit = await (await request.get('/auth-admin/audit-log?type=admin.user-banned')).text()
  expect(audit).toContain('grace.hopper@example.com')
})

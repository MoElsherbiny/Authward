import { afterEach, expect, it, vi } from 'vitest'
import { admin } from '../../src'
import { BASE, PASSWORD, pluginAuth } from '../fixtures/harness'

afterEach(() => {
  vi.useRealTimers()
})

it('sends the renewed cookie although the impersonation guard reads the session first', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 1) })
  const { auth } = pluginAuth([admin()])
  const { headers } = await auth.api.signUpEmail({
    body: { email: 'ada@example.com', password: PASSWORD, name: 'Ada' },
    returnHeaders: true,
  })
  const cookie = headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  vi.setSystemTime(Date.UTC(2026, 0, 2, 1))

  const response = await auth.handler(
    new Request(`${BASE}/api/auth/update-user`, {
      method: 'POST',
      headers: { cookie, origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ada L' }),
    }),
  )

  expect(response.status).toBe(200)
  expect(response.headers.getSetCookie().join()).toContain('Max-Age=604800')
})

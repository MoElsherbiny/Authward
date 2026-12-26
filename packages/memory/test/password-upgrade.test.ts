import { createAuth, createScryptHasher } from '@authward/core'
import { expect, it } from 'vitest'
import { memoryAdapter } from '../src/index'

it('accepts old credentials while enforcing the new policy on registration and replacement', async () => {
  const database = memoryAdapter()
  const config = {
    database,
    baseURL: 'https://app.test',
    secret: crypto.randomUUID() + crypto.randomUUID(),
  }
  const credentials = { enabled: true, password: createScryptHasher({ logN: 10 }) }
  const old = createAuth({ ...config, emailAndPassword: { ...credentials, minPasswordLength: 8 } })
  const email = 'upgrade@example.test'
  const password = crypto.randomUUID().slice(0, 12)
  await old.api.signUpEmail({ body: { email, password, name: 'Tester' } })
  const auth = createAuth({ ...config, emailAndPassword: credentials })
  const response = await auth.api.signInEmail({ body: { email, password }, asResponse: true })
  expect(response.ok).toBe(true)
  const headers = {
    cookie: response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
  }
  const short = `${crypto.randomUUID().slice(0, 13)}🪴`
  await expect(
    auth.api.changePassword({ headers, body: { currentPassword: password, newPassword: short } }),
  ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  await expect(
    auth.api.signUpEmail({ body: { email: 'new@example.test', name: 'New', password: short } }),
  ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  await auth.api.changePassword({
    headers,
    body: { currentPassword: password, newPassword: `${short}Z` },
  })
})

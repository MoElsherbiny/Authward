import { afterEach, expect, it, vi } from 'vitest'
import { getSession } from '../src'
import { makeServer, PASSWORD } from './server'

afterEach(() => {
  vi.useRealTimers()
})

/** A session a day old, so the next read may extend it. */
async function dueSession() {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 1) })
  const auth = makeServer()
  const { headers } = await auth.api.signUpEmail({
    body: { email: 'ada@example.com', password: PASSWORD, name: 'Ada' },
    returnHeaders: true,
  })
  const cookie = headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  vi.setSystemTime(Date.UTC(2026, 0, 2, 1))
  return { auth, request: new Request('http://app.test/account', { headers: { cookie } }) }
}

it('extends the session only when it is given somewhere to put the cookie', async () => {
  const { auth, request } = await dueSession()
  const set = vi.fn()

  const plain = await getSession(auth, request)
  const before = await auth.api.getSession({ headers: request.headers })
  await getSession(auth, request, { set })
  const after = await auth.api.getSession({ headers: request.headers })

  expect(plain?.user.email).toBe('ada@example.com')
  expect(before?.session.expiresAt).toEqual(new Date(Date.UTC(2026, 0, 8)))
  expect(after?.session.expiresAt).toEqual(new Date(Date.UTC(2026, 0, 9, 1)))
  expect(set.mock.calls[0]?.[0]).toContain('session_token')
  expect(set.mock.calls[0]?.[2]).toMatchObject({ maxAge: 604_800, path: '/' })
})

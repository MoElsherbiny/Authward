import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import { AuthwardError } from '../src/domain/errors'
import type { AuthOptions } from '../src/options/types'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { SESSION_COOKIE, setCookies, signedInUser } from './fixtures/session-helpers'

const BASE = 'http://app.test'
const password = 'correct horse battery'

function makeAuth(extra: Partial<AuthOptions> = {}) {
  const adapter = fakeAdapter()
  const auth = createAuth({
    secret: TEST_SECRET,
    database: adapter,
    baseURL: BASE,
    emailAndPassword: { enabled: true },
    ...extra,
  })
  return { auth, adapter }
}

const post = (path: string, cookie: string, body: unknown) =>
  new Request(`${BASE}/api/auth${path}`, {
    method: 'POST',
    headers: { cookie, origin: BASE, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

/** Signs in on day 1 and moves the clock a day on, so a refresh is due. */
async function dueForRefresh(extra: Partial<AuthOptions> = {}) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.UTC(2026, 0, 1))
  const { auth, adapter } = makeAuth(extra)
  const { cookie } = await signedInUser(await auth.$context)
  vi.setSystemTime(Date.UTC(2026, 0, 2, 1))
  const expiry = () => new Date(String(adapter.tables.session?.[0]?.expiresAt)).toISOString()
  return { auth, cookie, expiry, before: expiry() }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('session refresh through auth.api', () => {
  it('leaves the stored expiry alone when the cookie cannot be delivered', async () => {
    const { auth, cookie, expiry, before } = await dueForRefresh()

    const session = await auth.api.getSession({ headers: { cookie } })

    expect(session?.user).toBeTruthy()
    expect(expiry()).toBe(before)
  })

  it('extends the session and returns the cookie with returnHeaders', async () => {
    const { auth, cookie, expiry, before } = await dueForRefresh()

    const { data, headers } = await auth.api.getSession({
      headers: { cookie },
      returnHeaders: true,
    })

    expect(data?.user).toBeTruthy()
    expect(expiry()).not.toBe(before)
    expect(headers.getSetCookie().join()).toContain(`${SESSION_COOKIE}=`)
  })

  it('extends the session and sends the cookie with asResponse', async () => {
    const { auth, cookie, expiry, before } = await dueForRefresh()

    const response = await auth.api.getSession({ headers: { cookie }, asResponse: true })

    expect(expiry()).not.toBe(before)
    expect(setCookies(response).get(SESSION_COOKIE)).toContain('Max-Age=604800')
  })
})

describe('headers set before an error', () => {
  it('clears the cookie of a revoked session on a 401', async () => {
    const { auth } = makeAuth()
    const context = await auth.$context
    const { cookie, session } = await signedInUser(context)
    await context.sessions.revoke(session)

    const overHttp = await auth.handler(post('/update-user', cookie, { name: 'Ada' }))
    const overApi = await auth.api.updateUser({
      body: { name: 'Ada' },
      headers: { cookie, origin: BASE },
      asResponse: true,
    })

    for (const response of [overHttp, overApi]) {
      expect(response.status).toBe(401)
      expect(setCookies(response).get(SESSION_COOKIE)).toContain('Max-Age=0')
    }
  })

  it('keeps a renewed cookie when the endpoint fails afterwards', async () => {
    const { auth, cookie, expiry, before } = await dueForRefresh()

    const response = await auth.handler(post('/update-user', cookie, {}))

    expect(response.status).toBe(400)
    expect(expiry()).not.toBe(before)
    expect(setCookies(response).get(SESSION_COOKIE)).toContain('Max-Age=604800')
  })

  it('never sends the cookie of a sign-in that failed after it was made', async () => {
    const { auth } = makeAuth({
      hooks: {
        after: ({ path }) => {
          if (path === '/sign-in/email') throw new AuthwardError('FORBIDDEN')
        },
      },
    })
    await auth.api.signUpEmail({ body: { name: 'Ada', email: 'ada@example.com', password } })

    const response = await auth.handler(
      post('/sign-in/email', '', { email: 'ada@example.com', password }),
    )

    expect(response.status).toBe(403)
    expect(response.headers.getSetCookie()).toEqual([])
  })
})

describe('auth.api rate limits', () => {
  const signIn = { email: 'ada@example.com', password: 'wrong password here' }
  const headers = { 'x-forwarded-for': '203.0.113.9' }
  const limited: Partial<AuthOptions> = {
    rateLimit: { enabled: true, customRules: { '/sign-in/email': { window: 60, max: 2 } } },
    advanced: { ipAddressHeaders: ['x-forwarded-for'] },
  }

  it('counts calls that ask for it together with HTTP requests', async () => {
    const { auth } = makeAuth(limited)
    const call = () => auth.api.signInEmail({ body: signIn, headers, rateLimit: true })

    await expect(call()).rejects.toMatchObject({ code: 'INVALID_EMAIL_OR_PASSWORD' })
    const request = post('/sign-in/email', '', signIn)
    request.headers.set('x-forwarded-for', '203.0.113.9')
    await auth.handler(request)

    await expect(call()).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' })
    const response = await auth.api.signInEmail({
      body: signIn,
      headers,
      rateLimit: true,
      asResponse: true,
    })
    expect(response.status).toBe(429)
    expect(Number(response.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('does not limit trusted server calls by default', async () => {
    const { auth } = makeAuth(limited)
    for (let i = 0; i < 4; i += 1)
      await expect(auth.api.signInEmail({ body: signIn, headers })).rejects.toMatchObject({
        code: 'INVALID_EMAIL_OR_PASSWORD',
      })
  })
})

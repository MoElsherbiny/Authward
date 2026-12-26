import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import type { AuthOptions } from '../src/options/types'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { SESSION_COOKIE, setCookies, signedInUser } from './fixtures/session-helpers'

const BASE = 'http://app.test'

function makeAuth(extra: Partial<AuthOptions> = {}) {
  const adapter = fakeAdapter()
  const auth = createAuth({ secret: TEST_SECRET, database: adapter, baseURL: BASE, ...extra })
  return { auth, adapter }
}

function call(path: string, cookie: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('cookie', cookie)
  if (init.method === 'POST') {
    headers.set('origin', BASE)
    headers.set('content-type', 'application/json')
  }
  return new Request(`${BASE}/api/auth${path}`, { ...init, headers })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('ending other sessions', () => {
  it('needs a recent sign-in or the password to end other sessions', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 0, 1))
    const { auth } = makeAuth()
    const context = await auth.$context
    const me = await signedInUser(context)
    const other = await context.sessions.create(me.user.id, { ipAddress: null, userAgent: null })
    vi.setSystemTime(Date.UTC(2026, 0, 2, 1))
    const fresh = await auth.handler(call('/get-session', me.cookie))
    const cookie = setCookies(fresh).get(SESSION_COOKIE)?.split(';')[0] ?? me.cookie

    // Act
    const one = await auth.handler(
      call('/revoke-session', cookie, {
        method: 'POST',
        body: JSON.stringify({ sessionId: other.session.id }),
      }),
    )
    const others = await auth.handler(
      call('/revoke-other-sessions', cookie, { method: 'POST', body: '{}' }),
    )
    const own = await auth.handler(
      call('/revoke-session', cookie, {
        method: 'POST',
        body: JSON.stringify({ sessionId: me.session.id }),
      }),
    )

    // Assert
    expect(one.status).toBe(403)
    expect(others.status).toBe(403)
    expect(own.status).toBe(200)
    expect(await context.sessions.findByToken(other.token)).not.toBeNull()
  })
})

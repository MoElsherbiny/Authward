import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import type { AuthOptions } from '../src/options/types'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { fakeStorage } from './fixtures/fake-storage'
import { SESSION_COOKIE, setCookies, signedInUser } from './fixtures/session-helpers'

const BASE = 'http://app.test'
const DAY = 86_400_000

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

describe('sessions over HTTP', () => {
  it('returns the signed-in user and session without the token hash', async () => {
    // Arrange
    const { auth } = makeAuth()
    const { cookie, user } = await signedInUser(await auth.$context)

    // Act
    const response = await auth.handler(call('/get-session', cookie))
    const body = await response.json()

    // Assert
    expect(body.user.id).toBe(user.id)
    expect(body.session.userId).toBe(user.id)
    expect(body.session.tokenHash).toBeUndefined()
  })

  it('cannot sign in with a copy of the session table', async () => {
    // Arrange
    const { auth, adapter } = makeAuth()
    const context = await auth.$context
    await signedInUser(context)
    const stolenHash = String(adapter.tables.session?.[0]?.tokenHash)
    const { signValue } = await import('../src/cookies/signing')
    const forged = await signValue(stolenHash, await context.keyring.hmacKey('cookie'))

    // Act
    const response = await auth.handler(call('/get-session', `${SESSION_COOKIE}=${forged}`))

    // Assert
    expect(await response.json()).toBeNull()
  })

  it('clears a tampered cookie', async () => {
    // Arrange
    const { auth } = makeAuth()
    const { cookie } = await signedInUser(await auth.$context)

    // Act
    const response = await auth.handler(call('/get-session', `${cookie}x`))

    // Assert
    expect(await response.json()).toBeNull()
    expect(setCookies(response).get(SESSION_COOKIE)).toContain('Max-Age=0')
  })

  it('refreshes the cookie once updateAge has passed, and drops an expired session', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 0, 1))
    const { auth, adapter } = makeAuth()
    const { cookie } = await signedInUser(await auth.$context)

    // Act
    vi.setSystemTime(Date.UTC(2026, 0, 2, 1))
    const refreshed = await auth.handler(call('/get-session', cookie))
    vi.setSystemTime(Date.UTC(2026, 0, 2, 1) + 8 * DAY)
    const expired = await auth.handler(call('/get-session', cookie))

    // Assert
    expect(setCookies(refreshed).get(SESSION_COOKIE)).toContain('Max-Age=604800')
    expect(await expired.json()).toBeNull()
    expect(adapter.tables.session).toHaveLength(0)
  })

  it('lists sessions and revokes one, the others, or all', async () => {
    // Arrange
    const { auth } = makeAuth()
    const context = await auth.$context
    const me = await signedInUser(context)
    const other = await context.sessions.create(me.user.id, { ipAddress: null, userAgent: null })
    const third = await context.sessions.create(me.user.id, { ipAddress: null, userAgent: null })
    const stranger = await signedInUser(context, 'eve@example.com')

    // Act
    const list = await (await auth.handler(call('/list-sessions', me.cookie))).json()
    const notMine = await auth.handler(
      call('/revoke-session', me.cookie, {
        method: 'POST',
        body: JSON.stringify({ sessionId: stranger.session.id }),
      }),
    )
    await auth.handler(
      call('/revoke-session', me.cookie, {
        method: 'POST',
        body: JSON.stringify({ sessionId: other.session.id }),
      }),
    )
    await auth.handler(call('/revoke-other-sessions', me.cookie, { method: 'POST', body: '{}' }))
    const left = await context.sessions.listForUser(me.user.id)
    const all = await auth.handler(
      call('/revoke-sessions', me.cookie, { method: 'POST', body: '{}' }),
    )

    // Assert
    expect(list).toHaveLength(3)
    expect(list[0].tokenHash).toBeUndefined()
    expect(notMine.status).toBe(404)
    expect(await context.sessions.findByToken(third.token)).toBeNull()
    expect(left.map((s) => s.id)).toEqual([me.session.id])
    expect(setCookies(all).get(SESSION_COOKIE)).toContain('Max-Age=0')
    expect(await context.sessions.listForUser(me.user.id)).toEqual([])
    expect(await context.sessions.listForUser(stranger.user.id)).toHaveLength(1)
  })

  it('signs out and the next request has no session', async () => {
    // Arrange
    const { auth } = makeAuth()
    const { cookie } = await signedInUser(await auth.$context)

    // Act
    const out = await auth.handler(call('/sign-out', cookie, { method: 'POST', body: '{}' }))
    const after = await auth.handler(call('/get-session', cookie))

    // Assert
    expect(await out.json()).toEqual({ success: true })
    expect(await after.json()).toBeNull()
  })

  it('rejects a cross-site POST that carries the cookie', async () => {
    // Arrange
    const { auth } = makeAuth()
    const { cookie } = await signedInUser(await auth.$context)
    const request = call('/sign-out', cookie, { method: 'POST', body: '{}' })
    request.headers.set('origin', 'https://evil.test')

    // Act
    const response = await auth.handler(request)

    // Assert
    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('INVALID_ORIGIN')
  })

  it('needs a session for list-sessions', async () => {
    // Arrange
    const { auth } = makeAuth()

    // Act
    const response = await auth.handler(call('/list-sessions', ''))

    // Assert
    expect(response.status).toBe(401)
  })
})

describe('cookie cache and secondary storage', () => {
  it('serves from the cookie cache until the session is checked again', async () => {
    // Arrange
    const { auth } = makeAuth({ session: { cookieCache: { enabled: true } } })
    const context = await auth.$context
    const { cookie, session } = await signedInUser(context)
    const first = await auth.handler(call('/get-session', cookie))
    const cache = setCookies(first).get('authward.session_data')?.split(';')[0] ?? ''

    // Act
    await context.sessions.revoke(session)
    const cached = await auth.handler(call('/get-session', `${cookie}; ${cache}`))
    const fresh = await auth.handler(
      call('/get-session?disableCookieCache=true', `${cookie}; ${cache}`),
    )

    // Assert
    expect(cache).toContain('authward.session_data=')
    expect((await cached.json())?.session.id).toBe(session.id)
    expect(await fresh.json()).toBeNull()
  })

  it('keeps sessions only in secondary storage when asked', async () => {
    // Arrange
    const storage = fakeStorage()
    const { auth, adapter } = makeAuth({ secondaryStorage: storage })
    const { cookie, user } = await signedInUser(await auth.$context)

    // Act
    const body = await (await auth.handler(call('/get-session', cookie))).json()

    // Assert
    expect(body.user.id).toBe(user.id)
    expect(adapter.tables.session ?? []).toHaveLength(0)
    expect(storage.entries.size).toBeGreaterThan(0)
  })

  it('keeps a database copy too with storeSessionInDatabase', async () => {
    // Arrange
    const storage = fakeStorage()
    const { auth, adapter } = makeAuth({
      secondaryStorage: storage,
      session: { storeSessionInDatabase: true },
    })
    const { cookie } = await signedInUser(await auth.$context)

    // Act
    storage.entries.clear()
    const body = await (await auth.handler(call('/get-session', cookie))).json()

    // Assert
    expect(adapter.tables.session).toHaveLength(1)
    expect(body.session.id).toBe(adapter.tables.session?.[0]?.id)
  })
})

import { isAuthwardError } from '@authward/core'
import { describe, expect, it } from 'vitest'
import {
  getSession,
  getSessionCookie,
  type NextCookieOptions,
  parseSetCookie,
  toNextJsHandler,
  withCookies,
} from '../src'
import { BASE, makeServer, PASSWORD, post } from './server'

function cookieStore() {
  const jar = new Map<string, { value: string; options: NextCookieOptions | undefined }>()
  return {
    jar,
    set: (name: string, value: string, options?: NextCookieOptions) =>
      jar.set(name, { value, options }),
  }
}

const signUp = { email: 'ada@example.com', password: PASSWORD, name: 'Ada' }

describe('@authward/next', () => {
  it('serves every method through the route handlers', async () => {
    // Arrange
    const auth = makeServer()
    const { GET, POST } = toNextJsHandler(auth)
    const fromFunction = toNextJsHandler(auth.handler)

    // Act
    const created = await POST(post('/sign-up/email', signUp))
    const ok = await GET(new Request(`${BASE}/api/auth/ok`))
    const again = await fromFunction.DELETE(
      new Request(`${BASE}/api/auth/ok`, { method: 'DELETE' }),
    )

    const preflight = await fromFunction.OPTIONS(
      new Request(`${BASE}/api/auth/ok`, { method: 'OPTIONS' }),
    )

    // Assert
    // Authward answers preflights itself: 405 for a route other sites may not call.
    expect(preflight.status).toBe(405)
    expect(created.status).toBe(200)
    expect(ok.status).toBe(200)
    expect(again.status).toBe(405)
  })

  it('reads the session from request headers', async () => {
    // Arrange
    const auth = makeServer()
    const created = await auth.handler(post('/sign-up/email', signUp))
    const cookie = created.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ')

    // Act
    const session = await getSession(auth, { cookie })
    const anonymous = await getSession(auth, {})

    // Assert
    expect(session?.user.email).toBe('ada@example.com')
    expect(anonymous).toBeNull()
  })

  it('keeps cookies set by a Server Action call and throws on errors', async () => {
    // Arrange
    const auth = makeServer()
    const store = cookieStore()
    const headers = new Headers({ origin: BASE })

    // Act
    const data = await withCookies<{ user: { name: string } }>(store, () =>
      auth.api.signUpEmail({ body: signUp, headers, asResponse: true }),
    )
    const failure = await withCookies(store, () =>
      auth.api.signInEmail({
        body: { email: 'x@example.com', password: PASSWORD },
        headers,
        asResponse: true,
      }),
    ).catch((error: unknown) => error)

    // Assert
    expect(data.user.name).toBe('Ada')
    expect([...store.jar.keys()]).toContain('authward.session_token')
    expect(store.jar.get('authward.session_token')?.options).toMatchObject({
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
    })
    expect(isAuthwardError(failure) && failure.code).toBe('INVALID_EMAIL_OR_PASSWORD')
  })

  it('parses every Set-Cookie attribute', () => {
    // Arrange
    const line =
      'a=b%20c; Domain=x.test; Max-Age=60; Expires=Sun, 20 Dec 2026 10:00:00 GMT; Secure; SameSite=Strict'

    // Act
    const parsed = parseSetCookie(line)

    // Assert
    expect(parsed).toMatchObject({
      name: 'a',
      value: 'b c',
      options: { domain: 'x.test', maxAge: 60, secure: true, sameSite: 'strict' },
    })
    expect(parsed?.options.expires).toBeInstanceOf(Date)
    expect(parseSetCookie('broken-without-equals')).toBeNull()
  })

  it('handles non-JSON error responses and defaults missing error codes to INTERNAL_ERROR', async () => {
    // Arrange
    const store = cookieStore()

    // Act
    const htmlFailure = await withCookies(
      store,
      async () =>
        new Response('<html>Bad Gateway</html>', { status: 502, statusText: 'Bad Gateway' }),
    ).catch((error: unknown) => error)
    const noCodeFailure = await withCookies(store, async () =>
      Response.json({ message: 'boom' }, { status: 500 }),
    ).catch((error: unknown) => error)

    // Assert
    expect(isAuthwardError(htmlFailure) && htmlFailure.code).toBe('INTERNAL_ERROR')
    expect(isAuthwardError(noCodeFailure) && noCodeFailure.code).toBe('INTERNAL_ERROR')
  })

  it('finds the session cookie for middleware, with or without the secure prefix', () => {
    // Arrange
    const plain = new Request(BASE, { headers: { cookie: 'x=1; authward.session_token=abc' } })
    const secure = new Headers({ cookie: '__Secure-app.session_token=def' })
    const empty = new Headers({ cookie: 'authward.session_token=' })
    const malformed = new Headers({ cookie: 'authward.session_token; other=1' })

    // Act
    const values = [
      getSessionCookie(plain),
      getSessionCookie(secure, { cookiePrefix: 'app' }),
      getSessionCookie(empty),
      getSessionCookie(malformed),
      getSessionCookie(new Headers()),
    ]

    // Assert
    expect(values).toEqual(['abc', 'def', null, null, null])
  })
})

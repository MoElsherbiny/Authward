import { describe, expect, it } from 'vitest'
import { type AuthLocals, authHandlers, authMiddleware, forwardCookies, getSession } from '../src'
import { BASE, makeServer, PASSWORD } from './server'

type Server = ReturnType<typeof makeServer>

/** The shape of SolidStart's `FetchEvent`, so the middleware is checked against it. */
type FetchEvent = {
  request: Request
  locals: Record<string, unknown>
  response: { status?: number; headers: Headers }
  nativeEvent: unknown
}
type OnRequest = (event: FetchEvent) => Promise<unknown> | unknown

const signUpRequest = (): Request =>
  new Request(`${BASE}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' }),
  })

const fetchEvent = (path: string, headers: HeadersInit = {}): FetchEvent => ({
  request: new Request(`${BASE}${path}`, { headers }),
  locals: {},
  response: { headers: new Headers() },
  nativeEvent: {},
})

async function signUp(auth: Server): Promise<string> {
  const response = await auth.handler(signUpRequest())
  return response.headers
    .getSetCookie()
    .map((line: string) => line.split(';')[0])
    .join('; ')
}

describe('authHandlers', () => {
  it('serves GET, POST, PUT, PATCH, DELETE and OPTIONS through Authward', async () => {
    // Arrange
    const handlers = authHandlers(makeServer())

    // Act
    const ok = await handlers.GET({ request: new Request(`${BASE}/api/auth/ok`) })
    const created = await handlers.POST({ request: signUpRequest() })
    const put = await handlers.PUT({
      request: new Request(`${BASE}/api/auth/ok`, { method: 'PUT' }),
    })
    const patch = await handlers.PATCH({
      request: new Request(`${BASE}/api/auth/ok`, { method: 'PATCH' }),
    })
    const del = await handlers.DELETE({
      request: new Request(`${BASE}/api/auth/ok`, { method: 'DELETE' }),
    })
    const options = await handlers.OPTIONS({
      request: new Request(`${BASE}/api/auth/ok`, { method: 'OPTIONS' }),
    })

    // Assert
    expect(ok.status).toBe(200)
    expect(created.headers.getSetCookie().join()).toContain('authward.session_token')
    for (const response of [put, patch, del, options]) {
      expect(response.status).toBe(405)
    }
  })
})

describe('authMiddleware', () => {
  it('puts the session in locals for a signed-in visitor', async () => {
    // Arrange
    const auth = makeServer()
    const onRequest: OnRequest = authMiddleware(auth).onRequest
    const event = fetchEvent('/account', { cookie: await signUp(auth) })

    // Act
    await onRequest(event)

    // Assert
    const locals = event.locals as unknown as AuthLocals<typeof auth.options>
    expect(locals.user?.email).toBe('ada@example.com')
  })

  it('sets nulls for a forged cookie and skips the auth routes', async () => {
    // Arrange
    const auth = makeServer()
    const onRequest = authMiddleware(auth).onRequest
    const forged = fetchEvent('/account', { cookie: 'authward.session_token=forged.value' })
    const authRoute = fetchEvent('/api/auth/get-session')

    // Act
    await onRequest(forged)
    await onRequest(authRoute)

    // Assert
    expect(forged.locals).toEqual({ user: null, session: null })
    expect(authRoute.locals).toEqual({})
  })
})

describe('getSession and forwardCookies', () => {
  it('reads null when signed out and appends every cookie line', async () => {
    // Arrange
    const auth = makeServer()
    const response = await auth.handler(signUpRequest())
    const event = fetchEvent('/')

    // Act
    const data = await getSession(auth, event.request)
    forwardCookies(event, response)

    // Assert
    expect(data).toBeNull()
    expect(event.response.headers.getSetCookie()).toEqual(response.headers.getSetCookie())
  })
})

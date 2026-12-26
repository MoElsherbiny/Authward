import { describe, expect, it } from 'vitest'
import {
  authEndpoint,
  authPlugin,
  forwardCookies,
  getSession,
  type QwikCookieOptions,
  SESSION_KEY,
  sessionFrom,
} from '../src'
import { BASE, makeServer, PASSWORD } from './server'

type Server = ReturnType<typeof makeServer>

/** The shape of Qwik City's `RequestHandler` and the event fields it reads. */
type RequestEvent = {
  request: Request
  url: URL
  sharedMap: Map<string, unknown>
  send: (response: Response) => void
  cookie: { set: (name: string, value: string, options?: QwikCookieOptions) => void }
}
type RequestHandler = (event: RequestEvent) => Promise<void> | void

function signUpRequest(): Request {
  return new Request(`${BASE}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' }),
  })
}

function qwikEvent(request: Request): RequestEvent & { sent?: Response } {
  const event: RequestEvent & { sent?: Response } = {
    request,
    url: new URL(request.url),
    sharedMap: new Map(),
    send: (response) => {
      event.sent = response
    },
    cookie: { set: () => undefined },
  }
  return event
}

async function signUp(auth: Server): Promise<string> {
  const response = await auth.handler(signUpRequest())
  return response.headers
    .getSetCookie()
    .map((line: string) => line.split(';')[0])
    .join('; ')
}

describe('authEndpoint', () => {
  it('sends the Authward response', async () => {
    // Arrange
    const onRequest: RequestHandler = authEndpoint(makeServer())
    const event = qwikEvent(signUpRequest())

    // Act
    await onRequest(event)

    // Assert
    expect(event.sent?.status).toBe(200)
    expect(event.sent?.headers.getSetCookie().join()).toContain('authward.session_token')
  })
})

describe('authPlugin', () => {
  it('shares the session for a signed-in visitor', async () => {
    // Arrange
    const auth = makeServer()
    const plugin: RequestHandler = authPlugin(auth)
    const event = qwikEvent(new Request(`${BASE}/`, { headers: { cookie: await signUp(auth) } }))

    // Act
    await plugin(event)

    // Assert
    expect(sessionFrom<typeof auth.options>(event)?.user.email).toBe('ada@example.com')
  })

  it('shares null for a forged cookie and nothing on auth routes', async () => {
    // Arrange
    const auth = makeServer()
    const plugin = authPlugin(auth)
    const forged = qwikEvent(
      new Request(`${BASE}/`, { headers: { cookie: 'authward.session_token=forged.value' } }),
    )
    const authRoute = qwikEvent(new Request(`${BASE}/api/auth/ok`))

    // Act
    await plugin(forged)
    await plugin(authRoute)

    // Assert
    expect(forged.sharedMap.get(SESSION_KEY)).toBeNull()
    expect(authRoute.sharedMap.has(SESSION_KEY)).toBe(false)
    expect(sessionFrom(authRoute)).toBeNull()
  })
})

describe('getSession and forwardCookies', () => {
  it('reads null when signed out and keeps cookie attributes', async () => {
    // Arrange
    const auth = makeServer()
    const response = await auth.handler(signUpRequest())
    const set: Array<{ name: string; options: QwikCookieOptions | undefined }> = []

    // Act
    const data = await getSession(auth, new Request(`${BASE}/`))
    forwardCookies({ set: (name, _value, options) => set.push({ name, options }) }, response)

    // Assert
    expect(data).toBeNull()
    const token = set.find((cookie) => cookie.name === 'authward.session_token')
    expect(token?.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' })
  })
})

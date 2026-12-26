import { describe, expect, it } from 'vitest'
import {
  type AuthContextValues,
  authContext,
  authHandlers,
  cookieHeaders,
  getSession,
} from '../src'
import { BASE, makeServer, PASSWORD } from './server'

type Server = ReturnType<typeof makeServer>

/** The shape of a TanStack Start server route handler. */
type StartHandler = (ctx: {
  request: Request
  params: Record<string, string>
  context: unknown
}) => Response | Promise<Response>

const signUpRequest = (): Request =>
  new Request(`${BASE}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' }),
  })

async function signUp(auth: Server): Promise<string> {
  const response = await auth.handler(signUpRequest())
  return response.headers
    .getSetCookie()
    .map((line: string) => line.split(';')[0])
    .join('; ')
}

function run(auth: Server, request: Request): Promise<{ context: object }> {
  return authContext(auth)({
    request,
    next: (options) => ({ ...options, response: new Response() }),
  })
}

describe('authHandlers', () => {
  it('answers every method through Authward', async () => {
    // Arrange
    const handlers = authHandlers(makeServer())
    const get: StartHandler = handlers.GET
    const post: StartHandler = handlers.POST

    // Act
    const ok = await get({ request: new Request(`${BASE}/api/auth/ok`), params: {}, context: {} })
    const created = await post({ request: signUpRequest(), params: {}, context: {} })

    // Assert
    expect(ok.status).toBe(200)
    expect(created.headers.getSetCookie().join()).toContain('authward.session_token')
    expect(Object.keys(handlers).sort()).toEqual([
      'DELETE',
      'GET',
      'OPTIONS',
      'PATCH',
      'POST',
      'PUT',
    ])
  })
})

describe('authContext', () => {
  it('adds the session for a signed-in visitor', async () => {
    // Arrange
    const auth = makeServer()
    const cookie = await signUp(auth)

    // Act
    const { context } = await run(auth, new Request(`${BASE}/account`, { headers: { cookie } }))

    // Assert
    const values = context as AuthContextValues<typeof auth.options>
    expect(values.user?.email).toBe('ada@example.com')
    expect(values.session?.userId).toBe(values.user?.id)
  })

  it('adds nulls for a forged cookie and nothing on auth routes', async () => {
    // Arrange
    const auth = makeServer()
    const forged = new Request(`${BASE}/account`, {
      headers: { cookie: 'authward.session_token=forged.value' },
    })

    // Act
    const signedOut = await run(auth, forged)
    const authRoute = await run(auth, new Request(`${BASE}/api/auth/ok`))
    const lookalike = await run(auth, new Request(`${BASE}/api/authors`))

    // Assert
    expect(signedOut.context).toEqual({ user: null, session: null })
    expect(authRoute.context).toEqual({})
    expect(lookalike.context).toEqual({ user: null, session: null })
  })
})

describe('getSession and cookieHeaders', () => {
  it('reads the session and copies every cookie line', async () => {
    // Arrange
    const auth = makeServer()
    const response = await auth.handler(signUpRequest())
    const cookie = response.headers
      .getSetCookie()
      .map((line: string) => line.split(';')[0])
      .join('; ')

    // Act
    const data = await getSession(auth, new Request(`${BASE}/`, { headers: { cookie } }))

    // Assert
    expect(data?.user.name).toBe('Ada')
    expect(cookieHeaders(response).getSetCookie()).toEqual(response.headers.getSetCookie())
  })
})

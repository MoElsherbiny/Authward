import { describe, expect, it } from 'vitest'
import {
  type AstroCookies,
  type AuthLocals,
  astroHandler,
  authMiddleware,
  forwardCookies,
  getSession,
} from '../src'
import { BASE, makeServer, PASSWORD } from './server'

type Server = ReturnType<typeof makeServer>

/** The shapes of Astro's own `APIRoute` and `MiddlewareHandler`, so ours are checked against them. */
type AstroAPIContext = {
  request: Request
  url: URL
  locals: { user?: unknown; session?: unknown }
  cookies: AstroCookies
  params: Record<string, string | undefined>
  isPrerendered: boolean
  redirect(path: string, status?: number): Response
}
type APIRoute = (context: AstroAPIContext) => Response | Promise<Response>
type MiddlewareHandler = (
  context: AstroAPIContext,
  next: (rewrite?: string | URL | Request) => Promise<Response>,
) => Promise<Response> | Response | Promise<void> | void

function context(path: string, init: RequestInit = {}, isPrerendered = false): AstroAPIContext {
  const request = new Request(`${BASE}${path}`, init)
  return {
    request,
    url: new URL(request.url),
    locals: {},
    cookies: { set: () => undefined },
    params: {},
    isPrerendered,
    redirect: (path) => Response.redirect(new URL(path, BASE)),
  }
}

async function signUp(auth: Server): Promise<string> {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE },
      body: JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' }),
    }),
  )
  return response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
}

const page = async () => new Response('page')

describe('astroHandler', () => {
  it('serves the auth routes from one API route', async () => {
    // Arrange
    const ALL: APIRoute = astroHandler(makeServer())

    // Act
    const response = await ALL(context('/api/auth/ok'))

    // Assert
    expect(response.status).toBe(200)
  })
})

describe('authMiddleware', () => {
  it('puts the signed-in user in locals', async () => {
    // Arrange
    const auth = makeServer()
    const cookie = await signUp(auth)
    const onRequest: MiddlewareHandler = authMiddleware(auth)
    const ctx = context('/account', { headers: { cookie } })

    // Act
    await onRequest(ctx, page)

    // Assert
    const locals = ctx.locals as AuthLocals<typeof auth.options>
    expect(locals.user?.email).toBe('ada@example.com')
  })

  it('sets null locals for a forged cookie', async () => {
    // Arrange
    const ctx = context('/account', {
      headers: { cookie: 'authward.session_token=forged.value' },
    })

    // Act
    await authMiddleware(makeServer())(ctx, page)

    // Assert
    expect(ctx.locals).toEqual({ user: null, session: null })
  })

  it.each([
    ['a prerendered page', '/about', true, {}],
    ['an auth route', '/api/auth/get-session', false, {}],
  ])('skips %s', async (_name, path, prerendered, options) => {
    // Arrange
    const ctx = context(path, {}, prerendered)

    // Act
    const response = await authMiddleware(makeServer(), options)(ctx, page)

    // Assert
    expect(ctx.locals).toEqual({})
    expect(await response.text()).toBe('page')
  })

  it('reads a path that only starts like the base path', async () => {
    // Arrange
    const ctx = context('/api/authors')

    // Act
    await authMiddleware(makeServer())(ctx, page)

    // Assert
    expect(ctx.locals).toEqual({ user: null, session: null })
  })
})

describe('forwardCookies', () => {
  it('writes the cookies of an action sign-in', async () => {
    // Arrange
    const auth = makeServer()
    await signUp(auth)
    const set: string[] = []
    const response = await auth.api.signInEmail({
      body: { email: 'ada@example.com', password: PASSWORD },
      headers: new Headers({ origin: BASE }),
      asResponse: true,
    })

    // Act
    forwardCookies(
      { set: (name, _value, options) => void set.push(`${name}:${options?.path}`) },
      response,
    )

    // Assert
    expect(set).toContain('authward.session_token:/')
  })
})

describe('getSession', () => {
  it('reads the session from a request', async () => {
    // Arrange
    const auth = makeServer()
    const cookie = await signUp(auth)

    // Act
    const data = await getSession(auth, new Request(`${BASE}/`, { headers: { cookie } }))

    // Assert
    expect(data?.user.name).toBe('Ada')
  })
})

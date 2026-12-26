import { describe, expect, it } from 'vitest'
import {
  type AuthLocals,
  authHandle,
  forwardCookies,
  getSession,
  type SvelteKitCookies,
} from '../src'
import { BASE, makeServer, PASSWORD } from './server'

type Server = ReturnType<typeof makeServer>

/** The shape of SvelteKit's own `Handle`, so the hook is checked against it. */
type KitEvent = {
  request: Request
  url: URL
  locals: App
  cookies: SvelteKitCookies
  isSubRequest: boolean
}
type App = { user?: unknown; session?: unknown; other?: string }
type KitHandle = (input: {
  event: KitEvent
  resolve: (event: KitEvent, opts?: { preload?: () => boolean }) => Response | Promise<Response>
}) => Response | Promise<Response>

function event(path: string, init: RequestInit = {}): KitEvent {
  const request = new Request(`${BASE}${path}`, init)
  return {
    request,
    url: new URL(request.url),
    locals: {},
    cookies: { set: () => undefined },
    isSubRequest: false,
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

const page = (e: KitEvent) => new Response(`page ${e.url.pathname}`)

describe('authHandle', () => {
  it('serves the auth routes and never renders them as pages', async () => {
    // Arrange
    const handle: KitHandle = authHandle(makeServer())

    // Act
    const response = await handle({ event: event('/api/auth/ok'), resolve: page })

    // Assert
    expect(response.status).toBe(200)
    expect(await response.text()).not.toContain('page')
  })

  it('leaves a path that only starts like the base path to the app', async () => {
    // Arrange
    const handle: KitHandle = authHandle(makeServer())

    // Act
    const response = await handle({ event: event('/api/authors'), resolve: page })

    // Assert
    expect(await response.text()).toBe('page /api/authors')
  })

  it('puts the signed-in user in locals', async () => {
    // Arrange
    const auth = makeServer()
    const cookie = await signUp(auth)
    const handle: KitHandle = authHandle(auth)
    const e = event('/account', { headers: { cookie } })

    // Act
    await handle({ event: e, resolve: page })

    // Assert
    const locals = e.locals as AuthLocals<typeof auth.options>
    expect(locals.user?.email).toBe('ada@example.com')
    expect(locals.session?.userId).toBe(locals.user?.id)
  })

  it('sets null locals when signed out or with a forged cookie', async () => {
    // Arrange
    const handle: KitHandle = authHandle(makeServer())
    const e = event('/account', { headers: { cookie: 'authward.session_token=forged.value' } })

    // Act
    await handle({ event: e, resolve: page })

    // Assert
    expect(e.locals).toMatchObject({ user: null, session: null })
  })

  it('reads nothing while building or when told not to', async () => {
    // Arrange
    const auth = makeServer()
    const building = event('/api/auth/ok')
    const skipped = event('/account')

    // Act
    const prerendered = await authHandle(auth, { building: true })({
      event: building,
      resolve: page,
    })
    await authHandle(auth, { loadSession: false })({ event: skipped, resolve: page })

    // Assert
    expect(await prerendered.text()).toBe('page /api/auth/ok')
    expect(skipped.locals).toEqual({})
  })
})

describe('forwardCookies', () => {
  it('writes the cookies of a form action sign-in with a path', async () => {
    // Arrange
    const auth = makeServer()
    await signUp(auth)
    const set: { name: string; options: { path: string; httpOnly?: boolean } }[] = []
    const cookies: SvelteKitCookies = {
      set: (name, _value, options) => void set.push({ name, options }),
    }
    const response = await auth.api.signInEmail({
      body: { email: 'ada@example.com', password: PASSWORD },
      headers: new Headers({ origin: BASE }),
      asResponse: true,
    })

    // Act
    forwardCookies(cookies, response)

    // Assert
    expect(set.map((cookie) => cookie.name)).toContain('authward.session_token')
    expect(set.every((cookie) => cookie.options.path === '/' && cookie.options.httpOnly)).toBe(true)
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

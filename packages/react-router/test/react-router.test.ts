import { describe, expect, it } from 'vitest'
import { authRoute, cookieHeaders, getSession, requireSession } from '../src'
import { BASE, makeServer, PASSWORD } from './server'

type Server = ReturnType<typeof makeServer>

/** The shape of React Router's `LoaderFunction` and `ActionFunction`. */
type RouterArgs = { request: Request; params: Record<string, string | undefined>; context: unknown }
type RouterFunction = (args: RouterArgs) => Promise<Response> | Response

const args = (request: Request): RouterArgs => ({ request, params: {}, context: {} })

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
    .map((line) => line.split(';')[0])
    .join('; ')
}

describe('authRoute', () => {
  it('serves GET through the loader and POST through the action', async () => {
    // Arrange
    const { loader, action } = authRoute(makeServer())
    const asLoader: RouterFunction = loader
    const asAction: RouterFunction = action

    // Act
    const ok = await asLoader(args(new Request(`${BASE}/api/auth/ok`)))
    const created = await asAction(args(signUpRequest()))

    // Assert
    expect(ok.status).toBe(200)
    expect(created.status).toBe(200)
    expect(created.headers.getSetCookie().join()).toContain('authward.session_token')
  })
})

describe('requireSession', () => {
  it('returns the session for a signed-in visitor', async () => {
    // Arrange
    const auth = makeServer()
    const cookie = await signUp(auth)

    // Act
    const data = await requireSession(auth, new Request(`${BASE}/account`, { headers: { cookie } }))

    // Assert
    expect(data.user.email).toBe('ada@example.com')
  })

  it('throws a redirect with the page asked for when signed out or forged', async () => {
    // Arrange
    const auth = makeServer()
    const request = new Request(`${BASE}/account/billing?tab=2`, {
      headers: { cookie: 'authward.session_token=forged.value' },
    })

    // Act
    const thrown = await requireSession(auth, request, { returnToParam: 'next' }).catch(
      (error: unknown) => error,
    )

    // Assert
    expect(thrown).toBeInstanceOf(Response)
    const response = thrown as Response
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/sign-in?next=%2Faccount%2Fbilling%3Ftab%3D2')
  })

  it.each([
    'https://evil.test/x',
    '//evil.test',
    '/\\evil.test',
    'sign-in',
    '/\t/evil.test',
    '/.//evil.test',
  ])('refuses %s as a redirect target', async (redirectTo) => {
    // Arrange
    const auth = makeServer()

    // Act
    const attempt = requireSession(auth, new Request(`${BASE}/account`), { redirectTo })

    // Assert
    await expect(attempt).rejects.toThrow(TypeError)
  })
})

describe('requireSession return path', () => {
  it('never hands back a page that reads as another site', async () => {
    // Arrange
    const auth = makeServer()
    const request = new Request(`${BASE}//evil.test/x`)

    // Act
    const thrown = (await requireSession(auth, request, { returnToParam: 'next' }).catch(
      (error: unknown) => error,
    )) as Response

    // Assert
    const next = new URL(thrown.headers.get('location') ?? '', BASE).searchParams.get('next')
    expect(next).toBe('/evil.test/x')
  })
})

describe('getSession and cookieHeaders', () => {
  it('reads null when signed out and carries every cookie of a response', async () => {
    // Arrange
    const auth = makeServer()
    const response = await auth.handler(signUpRequest())

    // Act
    const signedOut = await getSession(auth, new Request(`${BASE}/`))
    const headers = cookieHeaders(response)

    // Assert
    expect(signedOut).toBeNull()
    expect(headers.getSetCookie()).toEqual(response.headers.getSetCookie())
    expect(headers.getSetCookie().join()).toContain('HttpOnly')
  })
})

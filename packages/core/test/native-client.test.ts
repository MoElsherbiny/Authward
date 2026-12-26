import { describe, expect, it } from 'vitest'
import { BASE, emailAuth, PASSWORD } from './fixtures/email-auth'
import { signedInUser } from './fixtures/session-helpers'

const BEARER_ON = { session: { bearer: true } }
const NATIVE = { 'x-authward-client': 'native' }

const call = (path: string, headers: Record<string, string>, body?: unknown) =>
  new Request(`${BASE}/api/auth${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

const cookieValue = (cookie: string) => cookie.slice(cookie.indexOf('=') + 1)
const emailOf = async (response: Response) =>
  ((await response.json()) as { user: { email: string } } | null)?.user.email

describe('a bearer token next to a cookie', () => {
  it('wins over a leftover session cookie', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const context = await auth.$context
    const old = await signedInUser(context, 'old@example.com')
    const now = await signedInUser(context, 'now@example.com')

    // Act
    const response = await auth.handler(
      call('/get-session', {
        cookie: old.cookie,
        authorization: `Bearer ${cookieValue(now.cookie)}`,
      }),
    )

    // Assert
    expect(await emailOf(response)).toBe('now@example.com')
  })

  it('lets a POST through when the device added a cookie but no origin', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const { cookie } = await signedInUser(await auth.$context)

    // Act
    const response = await auth.handler(
      call('/sign-out', { cookie, authorization: `Bearer ${cookieValue(cookie)}` }, {}),
    )

    // Assert
    expect(response.status).toBe(200)
  })

  it('changes nothing for a token with a wrong signature', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const { cookie } = await signedInUser(await auth.$context)
    const headers = { cookie, authorization: `Bearer ${cookieValue(cookie).slice(0, -2)}xx` }

    // Act
    const read = await auth.handler(call('/get-session', headers))
    const write = await auth.handler(call('/sign-out', headers, {}))

    // Assert
    expect(await read.json()).not.toBeNull()
    expect(write.status).toBe(403)
  })
})

describe('a native app call', () => {
  it('gets its token in a header and never in a cookie', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    await signedInUser(await auth.$context, 'ada@example.com')

    // Act
    const signUp = await auth.handler(
      call('/sign-up/email', NATIVE, { name: 'Bo', email: 'bo@example.com', password: PASSWORD }),
    )

    // Assert
    expect(signUp.status).toBe(200)
    expect(signUp.headers.get('set-auth-token')).not.toBeNull()
    expect(signUp.headers.getSetCookie()).toEqual([])
    expect(signUp.headers.get('set-auth-state') ?? '').not.toContain('session_token')
  })

  it('is never signed in by a cookie, or by a session cookie smuggled into its state', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const { cookie } = await signedInUser(await auth.$context)

    // Act
    const jar = await auth.handler(call('/get-session', { ...NATIVE, cookie }))
    const state = await auth.handler(
      call('/get-session', { ...NATIVE, 'x-authward-state': cookie }),
    )
    const paddedName = cookie.replace('=', ' =')
    const spaced = await auth.handler(
      call('/get-session', { ...NATIVE, 'x-authward-state': paddedName }),
    )
    const msCookie = cookie.replace('session_token=', 'ms_0123456789abcdef=')
    const multi = await auth.handler(
      call('/get-session', { ...NATIVE, 'x-authward-state': msCookie }),
    )

    // Assert
    expect(await jar.json()).toBeNull()
    expect(await state.json()).toBeNull()
    expect(await spaced.json()).toBeNull()
    expect(await multi.json()).toBeNull()
  })

  it('passes from a webview whose origin has no web address', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const { cookie } = await signedInUser(await auth.$context)
    const headers = { authorization: `Bearer ${cookieValue(cookie)}`, origin: 'tauri://localhost' }

    // Act
    const native = await auth.handler(call('/sign-out', { ...headers, ...NATIVE, cookie }, {}))

    // Assert
    expect(native.status).toBe(200)
    expect(native.headers.getSetCookie()).toEqual([])
  })

  it('means nothing unless bearer sessions are on', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signedInUser(await auth.$context)

    // Act
    const response = await auth.handler(call('/sign-out', { ...NATIVE, cookie }, {}))

    // Assert
    expect(response.status).toBe(403)
  })
})

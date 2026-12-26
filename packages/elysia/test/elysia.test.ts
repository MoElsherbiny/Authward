import { Elysia } from 'elysia'
import { describe, expect, it } from 'vitest'
import { authHandler, requireSession, sessionResolver } from '../src'
import { BASE, makeServer, PASSWORD, post } from './server'

function makeApp() {
  const auth = makeServer()
  return new Elysia()
    .all('/api/auth/*', authHandler(auth), { parse: 'none' })
    .resolve(sessionResolver<{ email: string }>(auth))
    .get('/me', ({ user }) => ({ email: user?.email }), { beforeHandle: requireSession() })
    .get('/open', ({ user }) => ({ signedIn: user !== null }))
}

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')

describe('@authward/elysia', () => {
  it('serves auth routes, reads the session and protects a route', async () => {
    // Arrange
    const app = makeApp()
    const body = { email: 'ada@example.com', password: PASSWORD, name: 'Ada' }

    // Act
    const anonymous = await app.handle(new Request(`${BASE}/me`))
    const created = await app.handle(post('/sign-up/email', body))
    const cookie = cookieOf(created)
    const me = await app.handle(new Request(`${BASE}/me`, { headers: { cookie } }))
    const open = await app.handle(new Request(`${BASE}/open`, { headers: { cookie } }))

    // Assert
    expect(anonymous.status).toBe(401)
    expect(await anonymous.json()).toEqual({ code: 'UNAUTHORIZED', message: 'Sign in first.' })
    expect(created.status).toBe(200)
    expect(created.headers.getSetCookie().length).toBeGreaterThan(0)
    expect(await me.json()).toEqual({ email: 'ada@example.com' })
    expect(await open.json()).toEqual({ signedIn: true })
  })

  it('refuses a cross-site request and a forged cookie', async () => {
    // Arrange
    const app = makeApp()
    const crossSite = new Request(`${BASE}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { origin: 'https://evil.test', 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'eve@example.com', password: PASSWORD, name: 'Eve' }),
    })

    // Act
    const refused = await app.handle(crossSite)
    const forged = await app.handle(
      new Request(`${BASE}/me`, { headers: { cookie: 'authward.session_token=forged' } }),
    )

    // Assert
    expect(refused.status).toBe(403)
    expect(forged.status).toBe(401)
  })

  it('signs out and the old cookie stops working', async () => {
    // Arrange
    const app = makeApp()
    const created = await app.handle(
      post('/sign-up/email', { email: 'bo@example.com', password: PASSWORD, name: 'Bo' }),
    )
    const cookie = cookieOf(created)

    // Act
    await app.handle(post('/sign-out', {}, cookie))
    const me = await app.handle(new Request(`${BASE}/me`, { headers: { cookie } }))

    // Assert
    expect(me.status).toBe(401)
  })
})

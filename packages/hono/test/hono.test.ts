import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { type AuthVariables, authHandler, requireSession, sessionMiddleware } from '../src'
import { BASE, makeServer, PASSWORD, post } from './server'

function app() {
  const auth = makeServer()
  const hono = new Hono<{ Variables: AuthVariables<{ email: string }> }>()
  hono.all('/api/auth/*', authHandler(auth))
  hono.use('/me', sessionMiddleware(auth), requireSession())
  hono.get('/me', (c) => c.json({ email: c.get('user')?.email }))
  return hono
}

describe('@authward/hono', () => {
  it('serves auth routes and protects a route', async () => {
    // Arrange
    const hono = app()
    const body = { email: 'ada@example.com', password: PASSWORD, name: 'Ada' }

    // Act
    const anonymous = await hono.request(`${BASE}/me`)
    const created = await hono.request(post('/sign-up/email', body))
    const cookie = created.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ')
    const me = await hono.request(`${BASE}/me`, { headers: { cookie } })

    // Assert
    expect(anonymous.status).toBe(401)
    expect(created.status).toBe(200)
    expect(await me.json()).toEqual({ email: 'ada@example.com' })
  })
})

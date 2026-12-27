import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import Koa from 'koa'
import { afterEach, describe, expect, it } from 'vitest'
import { type AuthState, authMiddleware, requireSession, sessionMiddleware } from '../src'
import { makeServer, PASSWORD } from './server'

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function listen(app: Koa): Promise<string> {
  const server = createServer(app.callback())
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

function makeApp(options: { parsed?: boolean; basePath?: string } = {}) {
  const auth = makeServer()
  const app = new Koa<AuthState<{ email: string }>>()
  if (options.parsed) {
    app.use(async (ctx, next) => {
      const chunks: Buffer[] = []
      for await (const chunk of ctx.req) chunks.push(chunk as Buffer)
      if (chunks.length > 0)
        (ctx.request as { body?: unknown }).body = JSON.parse(Buffer.concat(chunks).toString())
      await next()
    })
  }
  app.use(authMiddleware(auth, options.basePath ? { basePath: options.basePath } : {}))
  app.use(sessionMiddleware(auth))
  app.use(async (ctx, next) => (ctx.path === '/me' ? requireSession()(ctx, next) : next()))
  app.use((ctx) => {
    ctx.body = ctx.path === '/me' ? { email: ctx.state.user?.email } : { other: true }
  })
  return app
}

const headers = { origin: 'http://app.test', 'content-type': 'application/json' }
const signUp = JSON.stringify({ email: 'ada@example.com', password: PASSWORD, name: 'Ada' })

async function signUpFlow(base: string, path = '/api/auth') {
  const created = await fetch(`${base}${path}/sign-up/email`, {
    method: 'POST',
    headers,
    body: signUp,
  })
  const cookie = created.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  return { created, cookie, count: created.headers.getSetCookie().length }
}

describe('@authward/koa', () => {
  it('serves auth routes, keeps every cookie and protects a route', async () => {
    // Arrange
    const base = await listen(makeApp())

    // Act
    const anonymous = await fetch(`${base}/me`)
    const { created, cookie, count } = await signUpFlow(base)
    const me = await fetch(`${base}/me`, { headers: { cookie } })
    const session = await fetch(`${base}/api/auth/get-session`, { headers: { cookie } })

    // Assert
    expect(anonymous.status).toBe(401)
    expect(await anonymous.json()).toEqual({ code: 'UNAUTHORIZED', message: 'Sign in first.' })
    expect(created.status).toBe(200)
    expect(count).toBeGreaterThan(0)
    expect(await me.json()).toEqual({ email: 'ada@example.com' })
    expect((await session.json()).user.name).toBe('Ada')
  })

  it('works after a body parser has read the request', async () => {
    // Arrange
    const base = await listen(makeApp({ parsed: true }))

    // Act
    const { created, cookie } = await signUpFlow(base)
    const me = await fetch(`${base}/me`, { headers: { cookie } })

    // Assert
    expect(created.status).toBe(200)
    expect(me.status).toBe(200)
  })

  it('passes other paths on, including look-alike prefixes', async () => {
    // Arrange
    const base = await listen(makeApp())

    // Act
    const other = await fetch(`${base}/api/authx/sign-up/email`, {
      method: 'POST',
      headers,
      body: signUp,
    })

    // Assert
    expect(await other.json()).toEqual({ other: true })
  })

  it('refuses a cross-site sign-up and answers a bad sign-in without a session', async () => {
    // Arrange
    const base = await listen(makeApp())
    await signUpFlow(base)

    // Act
    const crossSite = await fetch(`${base}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { ...headers, origin: 'https://evil.test' },
      body: JSON.stringify({ email: 'eve@example.com', password: PASSWORD, name: 'Eve' }),
    })
    const wrong = await fetch(`${base}/api/auth/sign-in/email`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'ada@example.com', password: 'not the password' }),
    })
    const forged = await fetch(`${base}/me`, {
      headers: { cookie: 'authward.session_token=forged' },
    })

    // Assert
    expect(crossSite.status).toBe(403)
    expect(wrong.status).toBe(401)
    expect(wrong.headers.getSetCookie()).toEqual([])
    expect(forged.status).toBe(401)
  })

  it('serves only the base path it is given', async () => {
    // Arrange
    const base = await listen(makeApp({ basePath: '/auth/' }))

    // Act
    const outside = await fetch(`${base}/api/auth/get-session`)
    const inside = await fetch(`${base}/auth/get-session`)

    // Assert
    expect(await outside.json()).toEqual({ other: true })
    expect(inside.status).toBe(404)
  })

  it('keeps cookies set by earlier middleware', async () => {
    const auth = makeServer()
    const app = new Koa()
    app.use((ctx, next) => {
      ctx.cookies.set('lang', 'ar')
      return next()
    })
    app.use(authMiddleware(auth))
    const { created } = await signUpFlow(await listen(app))
    const cookies = created.headers.getSetCookie().join('\n')
    expect(cookies).toContain('lang=ar')
    expect(cookies).toContain('session_token=')
  })

  // Koa 2.0 reads `res._headers`, which newer Node.js versions removed, so its `append` sees no
  // earlier header and replaces it.
  it('keeps earlier cookies when Koa cannot read the headers already set', async () => {
    // Arrange
    const app = new Koa()
    app.response.append = function append(field, value) {
      this.set(field, value)
    }
    app.use((ctx, next) => {
      ctx.cookies.set('lang', 'ar')
      return next()
    })
    app.use(authMiddleware(makeServer()))

    // Act
    const { created } = await signUpFlow(await listen(app))

    // Assert
    const cookies = created.headers.getSetCookie().join('\n')
    expect(cookies).toContain('lang=ar')
    expect(cookies).toContain('session_token=')
  })

  it('answers a body over the limit with the JSON error shape', async () => {
    const app = new Koa()
    app.use(authMiddleware(makeServer(), { maxBodySize: 64 }))
    const base = await listen(app)
    const response = await fetch(`${base}/api/auth/sign-up/email`, {
      method: 'POST',
      headers,
      body: signUp,
    })
    expect(response.status).toBe(413)
    expect((await response.json()).code).toBe('PAYLOAD_TOO_LARGE')
  })
})

import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { AppFactory } from '@adonisjs/core/factories/app'
import { BodyParserMiddlewareFactory } from '@adonisjs/core/factories/bodyparser'
import { ServerFactory } from '@adonisjs/core/factories/http'
import type { HttpContext } from '@adonisjs/core/http'
import { afterEach, describe, expect, it } from 'vitest'
import { authHandler, requireSession, sessionMiddleware } from '../src'
import { makeServer, PASSWORD } from './server'

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function start(withBodyParser: boolean): Promise<string> {
  const auth = makeServer()
  const app = new AppFactory().create(new URL('./', import.meta.url))
  await app.init()
  const adonis = new ServerFactory().merge({ app }).create()
  const router = adonis.getRouter()
  const bodyParser = new BodyParserMiddlewareFactory().create()
  const route = router.any('/api/auth/*', authHandler(auth))
  if (withBodyParser) route.use((ctx: HttpContext, next) => bodyParser.handle(ctx, next))
  router
    .get('/me', ({ authward }: HttpContext) => ({
      email: (authward?.user as { email: string } | null)?.email,
    }))
    .use([sessionMiddleware(auth), requireSession()])
  await adonis.boot()
  const server = createServer((req, res) => adonis.handle(req, res))
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const headers = { origin: 'http://app.test', 'content-type': 'application/json' }

async function signUp(base: string, email = 'ada@example.com') {
  const response = await fetch(`${base}/api/auth/sign-up/email`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, password: PASSWORD, name: 'Ada' }),
  })
  const cookie = response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  return { response, cookie }
}

describe('@authward/adonisjs', () => {
  it.each([false, true])(
    'serves auth routes and protects a route (body parser: %s)',
    async (parsed) => {
      // Arrange
      const base = await start(parsed)

      // Act
      const anonymous = await fetch(`${base}/me`)
      const { response, cookie } = await signUp(base)
      const me = await fetch(`${base}/me`, { headers: { cookie } })
      const session = await fetch(`${base}/api/auth/get-session`, { headers: { cookie } })

      // Assert
      expect(anonymous.status).toBe(401)
      expect(await anonymous.json()).toEqual({ code: 'UNAUTHORIZED', message: 'Sign in first.' })
      expect(response.status).toBe(200)
      expect(response.headers.getSetCookie().length).toBeGreaterThan(0)
      expect(await me.json()).toEqual({ email: 'ada@example.com' })
      expect((await session.json()).user.name).toBe('Ada')
    },
  )

  it('refuses a cross-site request, a wrong password and a forged cookie', async () => {
    // Arrange
    const base = await start(true)
    await signUp(base)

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
})

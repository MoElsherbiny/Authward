import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import Fastify, { type FastifyRequest } from 'fastify'
import { describe, expect, it } from 'vitest'
import { authwardFastify, toWebRequest } from '../src'
import { makeServer, PASSWORD } from './server'

const origin = 'http://app.test'

describe('@authward/fastify', () => {
  it('signs up, reads the session and signs out through Fastify', async () => {
    // Arrange
    const app = Fastify()
    await app.register(authwardFastify, { auth: makeServer() })
    const body = { email: 'ada@example.com', password: PASSWORD, name: 'Ada' }

    // Act
    const created = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin },
      payload: body,
    })
    const cookie = [created.headers['set-cookie']]
      .flat()
      .map((line) => String(line).split(';')[0])
      .join('; ')
    const session = await app.inject({
      method: 'GET',
      url: '/api/auth/get-session',
      headers: { cookie },
    })
    const signedOut = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-out',
      headers: { origin, cookie },
    })

    // Assert
    expect(created.statusCode).toBe(200)
    expect(session.json().user.email).toBe('ada@example.com')
    expect(signedOut.statusCode).toBe(200)
    await app.close()
  })

  it('leaves preflights to Authward', async () => {
    // Arrange
    const app = Fastify()
    await app.register(authwardFastify, { auth: makeServer() })

    // Act
    const preflight = await app.inject({ method: 'OPTIONS', url: '/api/auth/ok' })

    // Assert
    expect(preflight.statusCode).toBe(405)
    await app.close()
  })

  it('serves a custom base path and passes raw text bodies on', async () => {
    // Arrange
    const app = Fastify()
    await app.register(authwardFastify, { auth: makeServer('/auth'), basePath: '/auth' })

    // Act
    const ok = await app.inject({ method: 'GET', url: '/auth/ok' })
    const text = await app.inject({
      method: 'POST',
      url: '/auth/sign-in/email',
      headers: { origin, 'content-type': 'text/plain' },
      payload: 'not json',
    })

    // Assert
    expect(ok.json()).toEqual({ ok: true })
    expect(text.statusCode).toBeGreaterThanOrEqual(400)
    await app.close()
  })

  it('normalizes a trailing slash in basePath and writes a parsed form back as a form', async () => {
    // Arrange
    const app = Fastify()
    await app.register(authwardFastify, { auth: makeServer('/auth'), basePath: '/auth/' })

    // Act
    const ok = await app.inject({ method: 'GET', url: '/auth/ok' })
    const web = toWebRequest({
      url: '/api/auth/sign-in/email',
      protocol: 'http',
      host: 'app.test',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: { email: 'ada@example.com' },
    } as unknown as FastifyRequest)

    // Assert
    expect(ok.json()).toEqual({ ok: true })
    expect(web.headers.get('content-type')).toBe('application/x-www-form-urlencoded')
    expect(await web.text()).toBe('email=ada%40example.com')
    await app.close()
  })

  it('reads its base path and body limit from the auth options', async () => {
    const auth = createAuth({
      secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
      baseURL: origin,
      basePath: '/auth',
      database: memoryAdapter(),
      emailAndPassword: { enabled: true },
      advanced: { maxBodySize: 2_000_000 },
    })
    const app = Fastify()
    await app.register(authwardFastify, { auth })
    const send = (size: number) =>
      app.inject({
        method: 'POST',
        url: '/auth/sign-in/email',
        headers: { origin },
        payload: { email: 'ada@example.com', password: 'x', pad: 'a'.repeat(size) },
      })

    const large = await send(1_500_000)
    const tooLarge = await send(2_500_000)

    expect(large.json().code).toBe('INVALID_EMAIL_OR_PASSWORD')
    expect(tooLarge.statusCode).toBe(413)
    expect(tooLarge.json().code).toBe('PAYLOAD_TOO_LARGE')
    await app.close()
  })

  it('leaves the content-type parsers and errors of the rest of the app alone', async () => {
    const app = Fastify()
    await app.register(authwardFastify, { auth: makeServer() })
    app.post('/json', async (request) => ({ received: request.body }))
    app.post('/fail', async () => {
      throw new Error('app error')
    })

    const json = await app.inject({ method: 'POST', url: '/json', payload: { a: 1 } })
    const form = await app.inject({
      method: 'POST',
      url: '/json',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'a=1',
    })
    const fail = await app.inject({ method: 'POST', url: '/fail' })

    expect(json.json()).toEqual({ received: { a: 1 } })
    expect(form.statusCode).toBe(415)
    expect(fail.json().message).toBe('app error')
    await app.close()
  })

  it('keeps cookies set by an earlier hook', async () => {
    const app = Fastify()
    app.addHook('onRequest', async (_request, reply) => {
      reply.header('set-cookie', 'lang=ar')
    })
    await app.register(authwardFastify, { auth: makeServer() })
    const created = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin },
      payload: { email: 'ada@example.com', password: PASSWORD, name: 'Ada' },
    })
    const cookies = [created.headers['set-cookie']].flat().join('\n')
    expect(cookies).toContain('lang=ar')
    expect(cookies).toContain('session_token=')
    await app.close()
  })
})

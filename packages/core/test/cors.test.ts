import { describe, expect, it } from 'vitest'
import { type AuthPlugin, AuthwardError, createAuth, createEndpoint } from '../src'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'

const BASE = 'http://app.test'
const FOREIGN = 'https://spa.example.org'

const routes: AuthPlugin = {
  id: 'open-routes',
  endpoints: {
    open: createEndpoint('/open', { method: 'POST', cors: true, oauthErrors: true }, (ctx) => ({
      cookie: ctx.headers.get('cookie'),
    })),
    broken: createEndpoint('/broken', { method: 'POST', cors: true, oauthErrors: true }, () => {
      throw new AuthwardError('NOT_FOUND', { message: 'Nothing here.' })
    }),
    closed: createEndpoint('/closed', { method: 'POST' }, () => ({ ok: true })),
  },
  rateLimit: [{ path: '/open', window: 60, max: 1 }],
}

function setup() {
  const auth = createAuth({
    secret: TEST_SECRET,
    database: fakeAdapter(),
    baseURL: BASE,
    advanced: { ipAddressHeaders: ['x-real-ip'] },
    plugins: [routes],
  })
  return (path: string, method: string, headers: Record<string, string> = {}) =>
    auth.handler(
      new Request(`${BASE}/api/auth${path}`, { method, headers: { origin: FOREIGN, ...headers } }),
    )
}

describe('endpoints marked cors', () => {
  it('answers another site without credentials, and never sees its cookies', async () => {
    // Arrange
    const send = setup()

    // Act
    const response = await send('/open', 'POST', { cookie: 'authward.session=stolen' })

    // Assert
    expect(response.status).toBe(200)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(response.headers.has('access-control-allow-credentials')).toBe(false)
    expect(await response.json()).toEqual({ cookie: null })
  })

  it('answers the preflight with the methods and headers other sites may use', async () => {
    // Arrange
    const send = setup()

    // Act
    const response = await send('/open', 'OPTIONS', { 'access-control-request-method': 'POST' })

    // Assert
    expect(response.status).toBe(204)
    expect(response.headers.get('access-control-allow-origin')).toBe('*')
    expect(response.headers.get('access-control-allow-methods')).toBe('POST')
    expect(response.headers.get('access-control-allow-headers')).toContain('authorization')
  })

  it('lets other sites read errors, rate limits included, in OAuth form', async () => {
    // Arrange
    const send = setup()
    await send('/open', 'POST', { 'x-real-ip': '10.0.0.1' })

    // Act
    const broken = await send('/broken', 'POST')
    const limited = await send('/open', 'POST', { 'x-real-ip': '10.0.0.1' })

    // Assert
    expect(broken.headers.get('access-control-allow-origin')).toBe('*')
    expect(await broken.json()).toMatchObject({
      error: 'invalid_request',
      error_description: 'Nothing here.',
      code: 'NOT_FOUND',
    })
    expect(limited.status).toBe(429)
    expect(limited.headers.get('access-control-allow-origin')).toBe('*')
    expect(limited.headers.has('retry-after')).toBe(true)
    expect(await limited.json()).toMatchObject({ error: 'temporarily_unavailable' })
  })

  it('leaves every other endpoint closed', async () => {
    // Arrange
    const send = setup()

    // Act
    const post = await send('/closed', 'POST')
    const preflight = await send('/closed', 'OPTIONS')

    // Assert
    expect(post.status).toBe(403)
    expect(post.headers.has('access-control-allow-origin')).toBe(false)
    expect(preflight.status).toBe(405)
    expect(preflight.headers.has('access-control-allow-origin')).toBe(false)
  })
})

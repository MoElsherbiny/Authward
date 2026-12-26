import {
  type Auth,
  type AuthOptions,
  addSessionCookies,
  createAuth,
  readSession,
} from '@authward/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cookiesOf, forwardTo, type IntegrationApp, runIntegrationSuite, suitePlugin } from '../src'
import { plainTextHasher } from '../src/app'
import { tableAdapter } from './fixtures/table-adapter'

const makeAuth = (options: Partial<AuthOptions> = {}): Auth =>
  createAuth({
    secret: crypto.randomUUID() + crypto.randomUUID(),
    baseURL: 'http://app.test',
    database: tableAdapter(),
    emailAndPassword: { enabled: true, password: plainTextHasher },
    rateLimit: { enabled: false },
    plugins: [suitePlugin()],
    ...options,
  }) as unknown as Auth

/** The auth routes, and `/me`, which needs a session. */
function app(auth: Auth, canSetCookies: boolean): IntegrationApp['fetch'] {
  return async (request) => {
    if (new URL(request.url).pathname !== '/me') return auth.handler(request)
    const { data, cookies } = await readSession(auth, request.headers, { canSetCookies })
    if (!data) return new Response(null, { status: 401 })
    return addSessionCookies(Response.json({ email: data.user.email }), cookies)
  }
}

// Plain counts: Vitest clears mocks before each test.
const calls = { make: 0, close: 0 }

runIntegrationSuite({
  name: 'defaults',
  protectedPath: '/me',
  make: () => {
    calls.make += 1
    return {
      fetch: app(makeAuth(), true),
      close: () => {
        calls.close += 1
      },
    }
  },
})
runIntegrationSuite({
  name: 'own address, and a helper that cannot set cookies',
  baseURL: 'https://other.test',
  authPath: '/auth',
  password: 'another long passphrase',
  protectedPath: '/me',
  extendsSession: false,
  make: async () => ({
    fetch: app(makeAuth({ baseURL: 'https://other.test', basePath: '/auth' }), false),
  }),
})
runIntegrationSuite({
  name: 'no protected route',
  make: () => ({ fetch: app(makeAuth(), true) }),
})

// In a `describe`, so it runs after the suites above.
describe('what the suite did with the app', () => {
  it('closed each app it opened', () => {
    // Assert
    expect(calls.make).toBeGreaterThan(10)
    expect(calls.close).toBe(calls.make)
  })
})

describe('forwardTo and cookiesOf', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends the path, query, method, headers and body to the listening server', async () => {
    // Arrange
    const sent = vi.fn(async (_url: string, _init: RequestInit) => new Response('ok'))
    vi.stubGlobal('fetch', sent)
    const forward = forwardTo('http://127.0.0.1:4000')
    const headers = { 'x-test': 'yes' }

    // Act
    await forward(new Request('http://app.test/a?b=c', { headers }))
    await forward(new Request('http://app.test/d', { method: 'POST', body: 'text' }))

    // Assert
    const [read, write] = sent.mock.calls
    expect(read?.[0]).toBe('http://127.0.0.1:4000/a?b=c')
    expect(read?.[1]).toMatchObject({ method: 'GET', body: null, redirect: 'manual' })
    expect(new Headers(read?.[1].headers).get('x-test')).toBe('yes')
    expect(write?.[0]).toBe('http://127.0.0.1:4000/d')
    expect(write?.[1]).toMatchObject({ method: 'POST', body: 'text' })
  })

  it('turns Set-Cookie lines into one Cookie header', () => {
    // Arrange
    const response = new Response()
    response.headers.append('set-cookie', 'a=1; Path=/; HttpOnly')
    response.headers.append('set-cookie', 'b=2')

    // Act and Assert
    expect(cookiesOf(response)).toBe('a=1; b=2')
  })
})

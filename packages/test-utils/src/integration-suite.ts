import { describe, expect, it } from 'vitest'
import { bodyTests } from './suite-bodies'
import { type Client, cookiesOf, type IntegrationApp, suiteClient } from './suite-client'
import { refreshTests } from './suite-refresh'

/** Settings for {@link runIntegrationSuite}. */
export interface IntegrationSuiteOptions {
  /** Shown in the test names, for example `hono`. */
  readonly name: string
  /**
   * Makes a fresh app, with Authward mounted at `authPath`, email and password on,
   * `suitePlugin()` among its plugins, and `baseURL` as its base URL. Called once per test.
   */
  readonly make: () => IntegrationApp | Promise<IntegrationApp>
  /** The app's base URL. Default `http://app.test`. */
  readonly baseURL?: string
  /** Where the auth routes are mounted. Default `/api/auth`. */
  readonly authPath?: string
  /**
   * A route the app protects with the framework's session helper. It must answer 401
   * without a session and JSON with the user's `email` with one.
   */
  readonly protectedPath?: string
  /**
   * Whether `protectedPath` sends the new cookie when it reads a session that is due to be
   * extended. Default `true`. Set `false` for a helper that can't set cookies: the suite then
   * checks that it leaves the session alone.
   */
  readonly extendsSession?: boolean
  /** A password the app's password rules accept. */
  readonly password?: string
}

let counter = 0
function uniqueEmail(): string {
  counter += 1
  return `suite-${counter}@example.com`
}

/**
 * Runs the shared integration tests: sign-up, sign-in, session cookies, sign-out,
 * cross-site refusal, every body type and method, session renewal and a protected route. Every framework and runtime integration,
 * first-party or community, must pass it.
 * @example
 * runIntegrationSuite({ name: 'hono', make: () => ({ fetch: (r) => app().request(r) }) })
 */
export function runIntegrationSuite(options: IntegrationSuiteOptions): void {
  const baseURL = options.baseURL ?? 'http://app.test'
  const authPath = options.authPath ?? '/api/auth'
  const password = options.password ?? 'correct horse battery'

  async function withApp(run: (api: Client) => Promise<void>): Promise<void> {
    const app = await options.make()
    try {
      await run(suiteClient(app, baseURL, authPath))
    } finally {
      await app.close?.()
    }
  }

  describe(`integration suite: ${options.name}`, () => {
    it('signs up with an HttpOnly session cookie and reads the session', () =>
      withApp(async (api) => {
        // Arrange
        const email = uniqueEmail()

        // Act
        const created = await api.post('/sign-up/email', { email, password, name: 'Ada' })
        const session = await api.get('/get-session', cookiesOf(created))

        // Assert
        expect(created.status).toBe(200)
        expect(created.headers.getSetCookie().join('\n')).toMatch(/HttpOnly/i)
        expect((await session.json())?.user?.email).toBe(email)
      }))

    it('signs in with the right password and refuses a wrong one', () =>
      withApp(async (api) => {
        // Arrange
        const email = uniqueEmail()
        await api.post('/sign-up/email', { email, password, name: 'Ada' })

        // Act
        const wrong = await api.post('/sign-in/email', { email, password: `${password}!` })
        const right = await api.post('/sign-in/email', { email, password })

        // Assert
        expect(wrong.status).toBe(401)
        expect(wrong.headers.getSetCookie()).toHaveLength(0)
        expect(right.status).toBe(200)
        expect(cookiesOf(right)).not.toBe('')
      }))

    it('refuses a sign-up posted from another site', () =>
      withApp(async (api) => {
        // Act
        const body = { email: uniqueEmail(), password, name: 'Eve' }
        const response = await api.post('/sign-up/email', body, { origin: 'https://evil.test' })

        // Assert
        expect(response.status).toBe(403)
      }))

    it('ends the session on sign-out', () =>
      withApp(async (api) => {
        // Arrange
        const email = uniqueEmail()
        const cookie = cookiesOf(await api.post('/sign-up/email', { email, password, name: 'Ada' }))

        // Act
        const out = await api.post('/sign-out', {}, { cookie })
        const after = await api.get('/get-session', cookie)

        // Assert
        expect(out.status).toBe(200)
        const setCookies = out.headers.getSetCookie()
        expect(setCookies.length).toBeGreaterThanOrEqual(2)
        expect(setCookies.some((line) => line.includes('session_token='))).toBe(true)
        expect(setCookies.some((line) => line.includes('session_data='))).toBe(true)
        expect((await after.json())?.user ?? null).toBeNull()
      }))

    it('forwards OAuth query strings and x-forwarded-proto: https', () =>
      withApp(async (api) => {
        const errorPage = await api.get('/error?error=access_denied&code=abc&state=xyz')
        const callback = await api.get('/callback/github?code=abc&state=xyz')
        const proxied = await api.get('/ok', '', { 'x-forwarded-proto': 'https' })

        expect(errorPage.status).toBe(400)
        expect(await errorPage.text()).toContain('<code>access_denied</code>')
        expect(callback.status).toBe(302)
        expect(callback.headers.get('location')).toContain('provider_not_found')
        expect(proxied.status).toBe(200)
        expect(await proxied.json()).toEqual({ ok: true })
      }))

    it('answers 404 for an unknown auth route', () =>
      withApp(async (api) => {
        // Act
        const response = await api.get('/no-such-route')

        // Assert
        expect(response.status).toBe(404)
      }))

    bodyTests(withApp)
    const protectedPath = options.protectedPath
    if (protectedPath) {
      refreshTests(withApp, protectedPath, options.extendsSession ?? true, password)
      it('protects a route with the session helper', () =>
        withApp(async (api) => {
          // Arrange
          const email = uniqueEmail()
          const cookie = cookiesOf(
            await api.post('/sign-up/email', { email, password, name: 'Ada' }),
          )

          // Act
          const anonymous = await api.page(protectedPath)
          const signedIn = await api.page(protectedPath, cookie)

          // Assert
          expect(anonymous.status).toBe(401)
          expect((await signedIn.json()).email).toBe(email)
        }))
    }
  })
}

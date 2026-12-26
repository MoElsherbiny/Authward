import { createAuth } from '../../src/create-auth'
import type { OAuthProvider } from '../../src/oauth/types'
import type { AuthOptions } from '../../src/options/types'
import { BASE, testHasher } from './email-auth'
import { fakeAdapter, TEST_SECRET } from './fake-adapter'
import type { MockProvider, MockUser } from './mock-provider'

/** An auth instance whose providers talk to `mock` instead of the network. */
export function oauthAuth(
  providers: readonly OAuthProvider[],
  mock: MockProvider,
  extra: Partial<AuthOptions> = {},
) {
  const adapter = fakeAdapter()
  const auth = createAuth({
    secret: TEST_SECRET,
    database: adapter,
    baseURL: BASE,
    trustedOrigins: ['https://app.example'],
    emailAndPassword: { enabled: true, password: testHasher },
    ...extra,
    socialProviders: providers,
    advanced: { ...extra.advanced, fetch: mock.fetch },
  })
  return { auth, adapter }
}

type Auth = ReturnType<typeof oauthAuth>['auth']

/** The `name=value` parts of every cookie a response set. */
export function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.slice(0, cookie.indexOf(';')))
    .filter((pair) => !pair.endsWith('='))
    .join('; ')
}

/** Calls `POST /sign-in/social` and returns the provider URL and the state cookie. */
export async function startSignIn(auth: Auth, body: Record<string, unknown>, cookie = '') {
  const headers = new Headers({ origin: BASE, 'content-type': 'application/json' })
  if (cookie) headers.set('cookie', cookie)
  const path = body.link ? '/link-social' : '/sign-in/social'
  const { link: _link, ...rest } = body
  const response = await auth.handler(
    new Request(`${BASE}/api/auth${path}`, { method: 'POST', headers, body: JSON.stringify(rest) }),
  )
  const data = (await response.json()) as { url: string; redirect: boolean; code?: string }
  return { response, data, stateCookie: cookiesFrom(response) }
}

/** Follows the provider's redirect back, as the browser would. */
export function callback(auth: Auth, url: URL | string, cookie: string) {
  return auth.handler(new Request(url.toString(), { headers: { cookie } }))
}

/** A full sign-in: start, approve at the mock, then the callback. */
export async function signInWith(
  auth: Auth,
  mock: MockProvider,
  user: MockUser,
  body: Record<string, unknown>,
) {
  const start = await startSignIn(auth, body)
  const back = await mock.approve(start.data.url, user)
  const response = await callback(auth, back, start.stateCookie)
  return { start, back, response, location: response.headers.get('location') ?? '' }
}

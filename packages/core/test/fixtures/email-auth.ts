import { createAuth } from '../../src/create-auth'
import type { EmailLinkData, SecurityNotice } from '../../src/options/email-password-types'
import type { AuthOptions } from '../../src/options/types'
import { createScryptHasher } from '../../src/password/hasher'
import { fakeAdapter, TEST_SECRET } from './fake-adapter'

export const BASE = 'http://app.test'
export const PASSWORD = 'correct horse battery'

/** Emails the app would have sent, by kind. */
export interface Outbox {
  readonly verification: EmailLinkData[]
  readonly reset: EmailLinkData[]
  readonly deletion: EmailLinkData[]
  readonly notices: SecurityNotice[]
}

/** A cheap hasher, so tests stay fast. Never use these settings in an app. */
export const testHasher: ReturnType<typeof createScryptHasher> = createScryptHasher({ logN: 10 })

/** An auth instance with email and password on, and every email captured in an outbox. */
export function emailAuth(extra: Partial<AuthOptions> = {}) {
  const adapter = fakeAdapter()
  const outbox: Outbox = { verification: [], reset: [], deletion: [], notices: [] }
  const auth = createAuth({
    secret: TEST_SECRET,
    database: adapter,
    baseURL: BASE,
    ...extra,
    emailAndPassword: {
      enabled: true,
      password: testHasher,
      // Most tests sign in straight after sign-up; tests of verification turn it on.
      requireEmailVerification: false,
      sendResetPassword: (data) => void outbox.reset.push(data),
      sendSecurityNotice: (data) => void outbox.notices.push(data),
      ...extra.emailAndPassword,
    },
    emailVerification: {
      sendVerificationEmail: (data) => void outbox.verification.push(data),
      ...extra.emailVerification,
    },
    user: {
      changeEmail: { enabled: true },
      deleteUser: { enabled: true },
      ...extra.user,
    },
  })
  return { auth, adapter, outbox }
}

/** Builds a request to an auth route, with JSON and an Origin header for POST. */
export function request(path: string, init: { body?: unknown; cookie?: string } = {}) {
  const headers = new Headers()
  if (init.cookie) headers.set('cookie', init.cookie)
  if (init.body === undefined) return new Request(`${BASE}/api/auth${path}`, { headers })
  headers.set('origin', BASE)
  headers.set('content-type', 'application/json')
  return new Request(`${BASE}/api/auth${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(init.body),
  })
}

/** The `name=value` part of the session cookie a response set, for the next request. */
export function sessionCookie(response: Response): string {
  const header = response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('authward.session_token='))
  if (!header) throw new Error('no session cookie was set')
  return header.slice(0, header.indexOf(';'))
}

/** Signs up a user over HTTP and returns the session cookie. */
export async function signUp(
  auth: { handler: (request: Request) => Promise<Response> },
  email = 'ada@example.com',
  password = PASSWORD,
) {
  const response = await auth.handler(
    request('/sign-up/email', { body: { name: 'Ada', email, password } }),
  )
  return { response, cookie: sessionCookie(response) }
}

/** Opens an emailed link. Without a cookie, as in another browser or a mail scanner. */
export function openLink(url: string | undefined, cookie = ''): Request {
  return new Request(url ?? '', cookie ? { headers: { cookie } } : {})
}

/** Presses the button on the confirm page: posts the link's token back as the form does. */
export function confirmLink(url: string | undefined): Request {
  const link = new URL(url ?? '')
  return new Request(`${link.origin}${link.pathname}`, {
    method: 'POST',
    headers: { origin: BASE },
    body: link.searchParams,
  })
}

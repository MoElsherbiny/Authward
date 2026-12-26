import { type AuthOptions, createAuth, createScryptHasher } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { decodeProtectedHeader } from 'jose'
import { jwt } from '../../src/plugin'
import type { JwtOptions } from '../../src/types'

export const BASE = 'http://app.test'
const PASSWORD = 'correct horse battery'
const KEY_MATERIAL = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'
const hasher = createScryptHasher({ logN: 10 })

/** An auth instance with email and password and the `jwt` plugin. */
export function jwtAuth<const O extends JwtOptions = Record<never, never>>(
  options: O = {} as O,
  extra: Partial<AuthOptions> = {},
) {
  const database = memoryAdapter()
  const auth = createAuth({
    secret: KEY_MATERIAL,
    database,
    baseURL: BASE,
    ...extra,
    plugins: [jwt(options), ...(extra.plugins ?? [])],
    emailAndPassword: { enabled: true, password: hasher },
  })
  return { auth, database }
}

type Handler = { handler: (request: Request) => Promise<Response> }

/** Signs up Ada and returns the cookie header that carries her session. */
export async function signedUp(auth: Handler): Promise<string> {
  const response = await auth.handler(
    new Request(`${BASE}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { origin: BASE, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', password: PASSWORD }),
    }),
  )
  return response.headers
    .getSetCookie()
    .map((header) => header.slice(0, header.indexOf(';')))
    .join('; ')
}

/** Calls a GET route, with a cookie when given. */
export function get(auth: Handler, path: string, cookie?: string): Promise<Response> {
  const init = cookie ? { headers: { cookie } } : {}
  return auth.handler(new Request(`${BASE}/api/auth${path}`, init))
}

/** Fetches a token for the given session, or for Ada signed up now. */
export async function tokenFor(auth: Handler, session?: string): Promise<string> {
  const cookie = session ?? (await signedUp(auth))
  const response = await get(auth, '/token', cookie)
  return ((await response.json()) as { token: string }).token
}

/** The `kid` in a token's header. */
export function kidOf(token: string): string | undefined {
  return decodeProtectedHeader(token).kid
}

/** The base64url JSON of a value, as a JWT part. */
export function part(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)))
}

/** Bytes as base64url without padding. */
export function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

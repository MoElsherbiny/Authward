import { vi } from 'vitest'
import type { OidcProviderOptions } from '../../src/oidc/types'
import { BASE, jwtAuth, signedUp } from './harness'

export const REDIRECT = 'https://client.test/callback'
export const VERIFIER = `${'v'.repeat(20)}erifier-for-the-pkce-check-1234567`

type Options = Partial<OidcProviderOptions>

/** An auth instance with the provider on, and Ada signed up. */
export async function provider(options: Options = {}) {
  const { auth, database } = jwtAuth({
    issuer: `${BASE}/api/auth`,
    oidcProvider: {
      loginPage: '/sign-in',
      consentPage: '/consent',
      scopes: ['notes:read'],
      ...options,
    },
  })
  const cookie = await signedUp(auth)
  return { auth, database, cookie }
}

export type Auth = Awaited<ReturnType<typeof provider>>['auth']

/** The S256 challenge for a verifier. */
export async function challengeOf(verifier: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
  )
  return btoa(String.fromCharCode(...digest))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** Adds a client on the server. */
export async function addClient(
  auth: Auth,
  type: 'public' | 'confidential' = 'confidential',
  extra: { scopes?: string[]; skipConsent?: boolean; redirectURIs?: string[] } = {},
) {
  return auth.api.createOidcClient({
    body: {
      name: 'Notes app',
      type,
      redirectURIs: extra.redirectURIs ?? [REDIRECT],
      scopes: extra.scopes ?? ['openid', 'profile', 'email', 'offline_access', 'notes:read'],
      ...(extra.skipConsent === undefined ? {} : { skipConsent: extra.skipConsent }),
    },
  })
}

/** Default authorize parameters for a client. */
export async function params(clientId: string, extra: Record<string, string> = {}) {
  return {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    scope: 'openid profile email offline_access',
    state: 'st-123',
    nonce: 'n-456',
    code_challenge: await challengeOf(VERIFIER),
    code_challenge_method: 'S256',
    ...extra,
  }
}

/** Calls a route over HTTP. */
export function call(
  auth: Auth,
  path: string,
  init: {
    method?: string
    cookie?: string
    form?: Record<string, string>
    json?: unknown
    headers?: Record<string, string>
  } = {},
): Promise<Response> {
  const headers: Record<string, string> = { origin: BASE, ...init.headers }
  if (init.cookie) headers.cookie = init.cookie
  let body: string | undefined
  if (init.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded'
    body = new URLSearchParams(init.form).toString()
  } else if (init.json !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(init.json)
  }
  const method = init.method ?? (body === undefined ? 'GET' : 'POST')
  return auth.handler(
    new Request(`${BASE}/api/auth${path}`, { method, headers, body: body ?? null }),
  )
}

/** Sends the browser to the authorize route and returns where it is sent next. */
export async function authorize(auth: Auth, query: Record<string, string>, cookie?: string) {
  const response = await call(
    auth,
    `/oidc/authorize?${new URLSearchParams(query)}`,
    cookie ? { cookie } : {},
  )
  return { response, location: response.headers.get('location') ?? '' }
}

/** Runs authorize and consent, and returns the code. */
export async function codeFor(auth: Auth, cookie: string, query: Record<string, string>) {
  let { location } = await authorize(auth, query, cookie)
  if (location.startsWith('/consent')) {
    const consentRequest = new URL(location, BASE).searchParams.get('consent_request') ?? ''
    const answer = await call(auth, '/oidc/consent', {
      cookie,
      json: { consentRequest, accept: true },
    })
    location = ((await answer.json()) as { redirectTo: string }).redirectTo
  }
  return new URL(location).searchParams.get('code') ?? ''
}

/** Exchanges a code at the token route. */
export function exchange(
  auth: Auth,
  form: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<Response> {
  return call(auth, '/oidc/token', {
    form: {
      grant_type: 'authorization_code',
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
      ...form,
    },
    headers,
  })
}

/** An HTTP Basic header. */
export function basic(id: string, secret: string): Record<string, string> {
  return {
    authorization: `Basic ${btoa(`${encodeURIComponent(id)}:${encodeURIComponent(secret)}`)}`,
  }
}

/** The JSON payload of a JWT. */
export function payloadOf(token: string): Record<string, unknown> {
  const part = token.split('.')[1] ?? ''
  return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>
}

/** Moves the clock forward. Needs fake timers. */
export const later = (seconds: number): void => {
  vi.setSystemTime(Date.now() + seconds * 1000)
}

export type Tokens = {
  access_token: string
  id_token?: string
  refresh_token?: string
  scope: string
  token_type: string
  expires_in: number
}

/** A confidential client, a code and the tokens it gives. */
export async function signedInTokens(
  auth: Auth,
  cookie: string,
  extra: Record<string, string> = {},
) {
  const { client, clientSecret } = await addClient(auth)
  const code = await codeFor(auth, cookie, await params(client.clientId, extra))
  const response = await exchange(auth, { code }, basic(client.clientId, clientSecret ?? ''))
  return { client, secret: clientSecret ?? '', tokens: (await response.json()) as Tokens }
}

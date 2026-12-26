import type { ClientResult, Fetcher } from '@authward/client'
import { createPkcePair, type PkceCrypto, type PkcePair } from './pkce'

/** The result of `expo-web-browser`'s `openAuthSessionAsync`. */
export type AuthSessionResult =
  | { readonly type: 'success'; readonly url: string }
  | { readonly type: string; readonly url?: undefined }

/** The parts of `expo-web-browser` used here: pass `import * as WebBrowser`. */
export interface AuthSessionBrowser {
  openAuthSessionAsync(
    url: string,
    redirectUrl: string,
    options?: { readonly preferEphemeralSession?: boolean },
  ): Promise<AuthSessionResult>
}

/** What the browser flows need from the Expo client. */
export interface BrowserSignInDeps {
  readonly authURL: string
  readonly callbackURL: string
  readonly browser: AuthSessionBrowser
  readonly crypto: PkceCrypto
  readonly $fetch: Fetcher
  readonly refetch: () => Promise<void>
}

/** A failure found on the device, in the client's `{ data, error }` shape. */
export const failed = (code: string, message: string): ClientResult<never> => ({
  data: null,
  error: { status: 0, code, message },
})

/** Makes the PKCE pair, or says how to give the client a crypto module. */
export async function pkceFor(crypto: PkceCrypto): Promise<ClientResult<PkcePair>> {
  try {
    return { data: await createPkcePair(crypto), error: null }
  } catch {
    return failed(
      'NOT_CONFIGURED',
      'This runtime has no Web Crypto. Pass crypto: expoCrypto(Crypto), with expo-crypto.',
    )
  }
}

/** True when `returned` is the app link itself, whatever query it carries. */
export function sameLink(returned: string, expected: string): boolean {
  try {
    const a = new URL(returned)
    const b = new URL(expected)
    const path = (url: URL): string => url.pathname.replace(/\/$/, '')
    return a.protocol === b.protocol && a.host === b.host && path(a) === path(b)
  } catch {
    return false
  }
}

/** The query the app link came back with, or the failure it names. */
export function readReturn(returned: string): ClientResult<URLSearchParams> {
  const query = new URL(returned).searchParams
  const error = query.get('error')
  if (error) {
    const code = /^[a-z0-9_-]{1,64}$/.test(error)
      ? error.replace(/-/g, '_').toUpperCase()
      : 'SIGN_IN_FAILED'
    return failed(code, 'The sign-in did not finish.')
  }
  return query.get('code')
    ? { data: query, error: null }
    : failed('INVALID_CALLBACK', 'The sign-in came back without a code.')
}

interface Returned {
  readonly query: URLSearchParams
  readonly verifier: string
}

type Start = (challenge: string) => Promise<ClientResult<Readonly<Record<string, string>>>>

/** Opens `/expo/authorize` in the browser and waits for the app link. Never throws. */
async function runFlow(deps: BrowserSignInDeps, start: Start): Promise<ClientResult<Returned>> {
  const pair = await pkceFor(deps.crypto)
  if (pair.error) return pair
  const { verifier, challenge } = pair.data
  try {
    const query = await start(challenge)
    if (query.error) return query
    const url = `${deps.authURL}/expo/authorize?${new URLSearchParams(query.data)}`
    const result = await deps.browser.openAuthSessionAsync(url, deps.callbackURL, {
      preferEphemeralSession: true,
    })
    if (result.type !== 'success' || !result.url)
      return failed('SIGN_IN_CANCELLED', 'The sign-in was cancelled.')
    if (!sameLink(result.url, deps.callbackURL))
      return failed('INVALID_CALLBACK', 'The sign-in came back to an unexpected link.')
    const back = readReturn(result.url)
    return back.error ? back : { data: { query: back.data, verifier }, error: null }
  } catch {
    return failed('BROWSER_FAILED', 'The sign-in window could not be opened.')
  }
}

/** Trades a one-time code and its verifier for a session. */
export async function exchange<T>(
  deps: Pick<BrowserSignInDeps, '$fetch' | 'refetch'>,
  code: string,
  verifier: string,
): Promise<ClientResult<T>> {
  const body = { code, verifier }
  const result = await deps.$fetch<T>({ path: '/expo/exchange', method: 'POST', body })
  if (!result.error) await deps.refetch()
  return result
}

async function signIn<T>(deps: BrowserSignInDeps, start: Start): Promise<ClientResult<T>> {
  const flow = await runFlow(deps, start)
  if (flow.error) return flow
  return exchange<T>(deps, flow.data.query.get('code') ?? '', flow.data.verifier)
}

/** Asks the server to start a flow, for the ones that carry more than a provider's name. */
async function serverFlow(
  deps: BrowserSignInDeps,
  path: '/expo/flow' | '/expo/link-flow',
  body: Readonly<Record<string, string>>,
): Promise<ClientResult<Readonly<Record<string, string>>>> {
  const started = await deps.$fetch<{ flow: string }>({
    path,
    method: 'POST',
    body: { ...body, callback: deps.callbackURL },
  })
  return started.error ? started : { data: { flow: started.data.flow }, error: null }
}

/**
 * Opens the provider's sign-in in the system browser (an ASWebAuthenticationSession on iOS,
 * a Custom Tab on Android), waits for the app link and trades the one-time code and the PKCE
 * verifier for a session. Never throws: failures come back as `{ error }`.
 */
export function signInWithBrowser<T>(
  deps: BrowserSignInDeps,
  provider: string,
): Promise<ClientResult<T>> {
  return signIn<T>(deps, async (challenge) => ({
    data: { provider, callback: deps.callbackURL, challenge },
    error: null,
  }))
}

/** Signs in through the SSO connection of a work email, in the system browser. Never throws. */
export function signInWithSso<T>(deps: BrowserSignInDeps, email: string): Promise<ClientResult<T>> {
  return signIn<T>(deps, (challenge) =>
    serverFlow(deps, '/expo/flow', { challenge, ssoEmail: email }),
  )
}

/**
 * Links a provider to the signed-in app user, in the system browser. The account is added
 * when the app hands the result back with its own session and verifier. Never throws.
 */
export async function linkWithBrowser(
  deps: BrowserSignInDeps,
  provider: string,
): Promise<ClientResult<{ status: boolean }>> {
  const flow = await runFlow(deps, (challenge) =>
    serverFlow(deps, '/expo/link-flow', { challenge, provider }),
  )
  if (flow.error) return flow
  const { query, verifier } = flow.data
  const body = { code: query.get('code') ?? '', proof: query.get('proof') ?? '', verifier }
  return deps.$fetch({ path: '/expo/link', method: 'POST', body })
}

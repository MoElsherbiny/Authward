import type { ClientResult } from '@authward/client'
import type { PkceCrypto } from './pkce'
import { type BrowserSignInDeps, exchange, pkceFor, readReturn, sameLink } from './social'
import type { ClientState } from './state'

/** How long the app remembers that it asked for a link, in seconds. As long as the server does. */
const REMEMBER = 3600

/** What the emailed-link helpers need from the Expo client. */
export interface AppLinkDeps extends Pick<BrowserSignInDeps, '$fetch' | 'refetch'> {
  readonly callbackURL: string
  readonly crypto: PkceCrypto
  readonly state: ClientState
}

/** Who to send a sign-in link to. */
export interface MagicLinkInput {
  readonly email: string
  /** The name for a new account. */
  readonly name?: string | undefined
}

/**
 * Emails a sign-in link that ends in the app. The browser that opens the link is not signed
 * in: it hands a one-time code to the app link, which only this app can redeem. Needs the
 * `magicLink` plugin.
 */
export async function sendAppMagicLink(
  deps: AppLinkDeps,
  input: MagicLinkInput,
): Promise<ClientResult<{ status: boolean }>> {
  const pair = await pkceFor(deps.crypto)
  if (pair.error) return pair
  const { challenge, verifier } = pair.data
  const started = await deps.$fetch<{ finishURL: string }>({
    path: '/expo/flow',
    method: 'POST',
    body: { callback: deps.callbackURL, challenge },
  })
  if (started.error) return started
  const callbackURL = started.data.finishURL
  // Saved first, so a link tapped at once always finds its verifier.
  await deps.state.write(challenge, verifier, REMEMBER)
  return deps.$fetch({
    path: '/sign-in/magic-link',
    method: 'POST',
    body: { ...input, callbackURL, errorCallbackURL: callbackURL },
  })
}

/**
 * Finishes a sign-in from a link that opened the app.
 * @returns `null` when the link is not the answer to a link this app asked for
 */
export async function finishAppLink<T>(
  deps: AppLinkDeps,
  url: string,
): Promise<ClientResult<T> | null> {
  if (!sameLink(url, deps.callbackURL)) return null
  const challenge = new URL(url).searchParams.get('state')
  const verifier = challenge ? await deps.state.read(challenge) : null
  if (!challenge || !verifier) return null
  await deps.state.write(challenge, null)
  const back = readReturn(url)
  return back.error ? back : exchange<T>(deps, back.data.get('code') ?? '', verifier)
}

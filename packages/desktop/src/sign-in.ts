import type { ClientResult, Fetcher } from '@authward/client'
import {
  type BrowserSignInDeps,
  linkWithBrowser,
  type PkceCrypto,
  signInWithBrowser,
  signInWithSso,
} from '@authward/expo'
import type { CallbackReceiver } from './receiver'

/** What the system browser flows need. */
export interface SystemBrowserDeps {
  readonly authURL: string
  readonly receiver: CallbackReceiver
  /** Opens a URL in the user's default browser: `shell.openExternal` or Tauri's `openUrl`. */
  readonly openExternal: (url: string) => unknown
  readonly crypto: PkceCrypto
  readonly $fetch: Fetcher
  readonly refetch: () => Promise<void>
}

/** Listens for the browser's return, runs one flow in the user's own browser, and stops listening. */
async function inSystemBrowser<T>(
  deps: SystemBrowserDeps,
  run: (deps: BrowserSignInDeps) => Promise<ClientResult<T>>,
): Promise<ClientResult<T>> {
  let pending: Awaited<ReturnType<CallbackReceiver['start']>>
  try {
    pending = await deps.receiver.start()
  } catch {
    return {
      data: null,
      error: { status: 0, code: 'BROWSER_FAILED', message: 'Could not listen for the sign-in.' },
    }
  }
  try {
    return await run({
      ...deps,
      callbackURL: pending.callbackURL,
      browser: {
        openAuthSessionAsync: async (url) => {
          await deps.openExternal(url)
          const returned = await pending.wait()
          return returned ? { type: 'success', url: returned } : { type: 'cancel' }
        },
      },
    })
  } finally {
    pending.close()
  }
}

/**
 * Social sign-in in the user's own browser, where their passwords and passkeys already are
 * (RFC 8252). The receiver starts listening first, the browser signs in, and the one-time code
 * that comes back is traded with the PKCE verifier, which never leaves the app. Whoever is
 * signed in to your website in that browser stays signed in.
 */
export function signInWithSystemBrowser<T>(
  deps: SystemBrowserDeps,
  provider: string,
): Promise<ClientResult<T>> {
  return inSystemBrowser(deps, (flow) => signInWithBrowser<T>(flow, provider))
}

/** Signs in through the SSO connection of a work email, in the user's own browser. */
export function signInSsoWithSystemBrowser<T>(
  deps: SystemBrowserDeps,
  email: string,
): Promise<ClientResult<T>> {
  return inSystemBrowser(deps, (flow) => signInWithSso<T>(flow, email))
}

/** Links a provider to the signed-in app user, in the user's own browser. */
export function linkWithSystemBrowser(
  deps: SystemBrowserDeps,
  provider: string,
): Promise<ClientResult<{ status: boolean }>> {
  return inSystemBrowser(deps, (flow) => linkWithBrowser(flow, provider))
}

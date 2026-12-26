/**
 * Google One Tap for the browser: loads Google's script, shows the prompt and signs in.
 * @module
 */
import type { ClientError } from './fetch-types'

const SCRIPT = 'https://accounts.google.com/gsi/client'

/** The part of an auth client that One Tap uses. Any client from `createAuthClient` fits. */
export interface OneTapClient {
  readonly signIn: {
    social(input: {
      provider: string
      idToken: { token: string; nonce: string }
    }): Promise<{ readonly data: unknown; readonly error: ClientError | null }>
  }
}

/** Settings for {@link googleOneTap}. */
export interface OneTapOptions {
  /** The Google client id, the same one `google()` has on the server. */
  readonly clientId: string
  /** Signs a returning user in without a press, when only one Google session fits. Default false. */
  readonly autoSelect?: boolean
  /** Closes the prompt when the user clicks elsewhere. Default true. */
  readonly cancelOnTapOutside?: boolean
  /** The words of the prompt. Default `signin`. */
  readonly context?: 'signin' | 'signup' | 'use'
  /** The `nonce` of your Content Security Policy, for the script tag. */
  readonly scriptNonce?: string
  /** Closes the prompt when aborted, for example when the page changes. */
  readonly signal?: AbortSignal
}

/** How a prompt ended. */
export type OneTapResult =
  /** Signed in, or a second factor is needed: read `data` as the answer of `signIn.social`. */
  | { readonly status: 'done'; readonly data: unknown }
  /** The user closed the prompt, or `signal` did. */
  | { readonly status: 'dismissed' }
  /** Google did not show it: no Google session, a recent refusal, or a browser setting. */
  | { readonly status: 'skipped' }
  /** The server refused the sign-in. */
  | { readonly status: 'failed'; readonly error: ClientError }

interface PromptMoment {
  isSkippedMoment(): boolean
  isDismissedMoment(): boolean
  getDismissedReason(): string
}

interface GoogleId {
  initialize(config: Readonly<Record<string, unknown>>): void
  prompt(listener: (moment: PromptMoment) => void): void
  cancel(): void
  disableAutoSelect(): void
}

const googleId = (): GoogleId | undefined =>
  (globalThis as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id

let loading: Promise<GoogleId> | undefined

function load(scriptNonce: string | undefined): Promise<GoogleId> {
  const ready = googleId()
  if (ready) return Promise.resolve(ready)
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    if (scriptNonce) script.nonce = scriptNonce
    const failed = () => {
      script.remove()
      loading = undefined
      reject(new Error("Google's sign-in script did not load."))
    }
    script.onerror = failed
    script.onload = () => {
      const id = googleId()
      if (id) resolve(id)
      else failed()
    }
    document.head.append(script)
  })
  return loading
}

/** 32 random bytes. The server accepts the ID token only with the nonce it was made for. */
function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Shows Google One Tap and signs the user in with the answer. It resolves once the prompt
 * ends, however it ends. Google decides whether to show it, so always keep a normal
 * `signIn.social` button on the page.
 * @example
 * const result = await googleOneTap(authClient, { clientId: GOOGLE_CLIENT_ID })
 * if (result.status === 'done') location.assign('/dashboard')
 * @throws Error when Google's script can't be loaded
 */
export async function googleOneTap(
  client: OneTapClient,
  options: OneTapOptions,
): Promise<OneTapResult> {
  const { signal } = options
  if (signal?.aborted) return { status: 'dismissed' }
  const id = await load(options.scriptNonce)
  if (signal?.aborted) return { status: 'dismissed' }
  const nonce = createNonce()
  return new Promise<OneTapResult>((resolve, reject) => {
    const abort = () => {
      id.cancel()
      resolve({ status: 'dismissed' })
    }
    signal?.addEventListener('abort', abort, { once: true })
    const finish = (result: OneTapResult) => {
      signal?.removeEventListener('abort', abort)
      resolve(result)
    }
    id.initialize({
      client_id: options.clientId,
      nonce,
      auto_select: options.autoSelect ?? false,
      cancel_on_tap_outside: options.cancelOnTapOutside ?? true,
      context: options.context ?? 'signin',
      itp_support: true,
      callback: ({ credential }: { credential: string }) => {
        client.signIn
          .social({ provider: 'google', idToken: { token: credential, nonce } })
          .then(({ data, error }) =>
            finish(error ? { status: 'failed', error } : { status: 'done', data }),
          )
          .catch(reject)
      },
    })
    id.prompt((moment) => {
      if (moment.isSkippedMoment()) finish({ status: 'skipped' })
      // This moment also follows a success, which the callback answers.
      else if (moment.isDismissedMoment() && moment.getDismissedReason() !== 'credential_returned')
        finish({ status: 'dismissed' })
    })
  })
}

/**
 * Stops Google from signing the user straight back in after they sign out. Call it with
 * `signOut` when you use `autoSelect`.
 */
export function disableOneTapAutoSelect(): void {
  googleId()?.disableAutoSelect()
}

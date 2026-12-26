import type { ClientResult, Fetcher } from '@authward/client'

/**
 * A native passkey module, such as `react-native-passkey`'s `Passkey`. It takes the WebAuthn
 * options JSON from the server and resolves the response JSON. The server's `rpID` must be
 * a domain the app is associated with (Associated Domains on iOS, Digital Asset Links on
 * Android).
 */
export interface NativePasskeyModule {
  create(options: unknown): Promise<unknown>
  get(options: unknown): Promise<unknown>
}

/** What the passkey helpers need from the Expo client. */
export interface PasskeyDeps {
  readonly passkey: NativePasskeyModule
  readonly $fetch: Fetcher
  readonly refetch: () => Promise<void>
}

const promptFailed = (error: unknown): ClientResult<never> => ({
  data: null,
  error: {
    status: 0,
    code: 'PASSKEY_PROMPT_FAILED',
    message: error instanceof Error ? error.message : 'The passkey prompt failed.',
  },
})

/** Adds a passkey to the signed-in user, after the system prompt. Needs the `passkey` plugin. */
export async function addNativePasskey<T>(
  deps: PasskeyDeps,
  name?: string,
): Promise<ClientResult<T>> {
  const ask = await deps.$fetch<unknown>({
    path: '/passkey/generate-register-options',
    method: 'GET',
  })
  if (ask.error) return ask
  let response: unknown
  try {
    response = await deps.passkey.create(ask.data)
  } catch (error) {
    return promptFailed(error)
  }
  return deps.$fetch<T>({
    path: '/passkey/verify-registration',
    method: 'POST',
    body: { response, ...(name ? { name } : {}) },
  })
}

/** What a passkey is asked for: to sign in, as the second step, or to confirm a change. */
export type NativePasskeyUse = 'sign-in' | 'two-factor' | 'step-up'

const ROUTES = {
  'sign-in': ['GET', '/passkey/generate-authenticate-options', '/sign-in/passkey'],
  'two-factor': ['POST', '/passkey/two-factor-options', '/passkey/verify-two-factor'],
  'step-up': ['POST', '/passkey/step-up-options', '/passkey/verify-step-up'],
} as const

/**
 * Asks for a passkey with the system prompt, to sign in unless `use` says otherwise. Needs
 * the `passkey` plugin.
 */
export async function signInWithNativePasskey<T>(
  deps: PasskeyDeps,
  use: NativePasskeyUse = 'sign-in',
): Promise<ClientResult<T>> {
  const [method, options, verify] = ROUTES[use]
  const ask = await deps.$fetch<unknown>({ path: options, method })
  if (ask.error) return ask
  let response: unknown
  try {
    response = await deps.passkey.get(ask.data)
  } catch (error) {
    return promptFailed(error)
  }
  const result = await deps.$fetch<T>({ path: verify, method: 'POST', body: { response } })
  if (!result.error && use !== 'step-up') await deps.refetch()
  return result
}

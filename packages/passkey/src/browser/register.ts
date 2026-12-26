import { startRegistration } from '@simplewebauthn/browser'
import { load, type PasskeyAuthClient, type PasskeyResult, promptError } from './types'

type Json = Parameters<typeof startRegistration>[0]['optionsJSON']

/**
 * Adds a passkey to the signed-in user, after the browser prompt. With `automatic: true` the
 * browser adds it without a prompt, if the user just signed in with a saved password. Call that
 * right after a password sign-in and ignore an error: it means the browser chose not to.
 */
export async function addPasskey<T = unknown>(
  client: PasskeyAuthClient,
  options: { readonly name?: string; readonly automatic?: boolean } = {},
): Promise<PasskeyResult<T>> {
  const automatic = options.automatic === true
  const ask = await load<Json>(client, {
    path: '/passkey/generate-register-options',
    method: 'GET',
    ...(automatic ? { query: { automatic: 'true' } } : {}),
  })
  if (ask.error) return ask
  let response: unknown
  try {
    response = await startRegistration({ optionsJSON: ask.data, useAutoRegister: automatic })
  } catch (error) {
    return promptError(error)
  }
  return client.$fetch<T>({
    path: '/passkey/verify-registration',
    method: 'POST',
    body: {
      response,
      ...(options.name ? { name: options.name } : {}),
      ...(automatic ? { automatic } : {}),
    },
  })
}

/**
 * Finishes a passkey sign-up on the page the emailed link opens: makes the passkey, creates the
 * account and signs in. Browsers want a click first, so call it from a button.
 * @param options.token the `token` from the page's URL
 */
export async function signUpWithPasskey<T = unknown>(
  client: PasskeyAuthClient,
  options: { readonly token: string; readonly name?: string },
): Promise<PasskeyResult<T>> {
  const { token, name } = options
  const ask = await load<Json>(client, {
    path: '/passkey/sign-up-options',
    method: 'POST',
    body: { token },
  })
  if (ask.error) return ask
  let response: unknown
  try {
    response = await startRegistration({ optionsJSON: ask.data })
  } catch (error) {
    return promptError(error)
  }
  const result = await client.$fetch<T>({
    path: '/sign-up/passkey',
    method: 'POST',
    body: { token, response, ...(name ? { name } : {}) },
  })
  if (!result.error) await client.$session.refetch()
  return result
}

import { startAuthentication, WebAuthnAbortService } from '@simplewebauthn/browser'
import { signalUnknown } from './signals'
import { type Loaded, load, type PasskeyAuthClient, type PasskeyResult, promptError } from './types'

type AuthJson = Parameters<typeof startAuthentication>[0]['optionsJSON'] & {
  readonly challengeExpiresIn?: number
}

/** Where the passkey is used: to sign in, as a second factor, or to confirm a change. */
export type PasskeyUse = 'sign-in' | 'two-factor' | 'step-up'

const ROUTES: Record<PasskeyUse, { options: string; method: 'GET' | 'POST'; verify: string }> = {
  'sign-in': {
    options: '/passkey/generate-authenticate-options',
    method: 'GET',
    verify: '/sign-in/passkey',
  },
  'two-factor': {
    options: '/passkey/two-factor-options',
    method: 'POST',
    verify: '/passkey/verify-two-factor',
  },
  'step-up': {
    options: '/passkey/step-up-options',
    method: 'POST',
    verify: '/passkey/verify-step-up',
  },
}

/** Options for {@link signInWithPasskey}. */
export interface SignInWithPasskeyOptions {
  /** What the passkey is for. Default `sign-in`. */
  readonly use?: PasskeyUse
  /** Offer passkeys in the browser's autofill instead of opening a prompt. */
  readonly autoFill?: boolean
  /** Stops waiting, for example when the user leaves the sign-in page. */
  readonly signal?: AbortSignal
}

/** Autofill asks for a new challenge this long before the old one ends, in seconds. */
const RENEW_BEFORE = 30
/** How long to wait before asking again when the server can't be reached, in milliseconds. */
const RETRY_AFTER = 15_000

const sleep = (ms: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  })

/** A network failure or a busy server, which can be over in a moment. */
const mayPass = (status: number): boolean => status === 0 || status === 429 || status >= 500

type Prompted =
  { readonly answer: unknown } | { readonly renew: true } | { readonly error: unknown }

/** Runs one prompt. An autofill prompt is taken back shortly before its challenge ends. */
async function prompt(options: AuthJson, settings: SignInWithPasskeyOptions): Promise<Prompted> {
  const { challengeExpiresIn, ...optionsJSON } = options
  const { autoFill, signal } = settings
  let renew = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = (): void => WebAuthnAbortService.cancelCeremony()
  signal?.addEventListener('abort', cancel)
  if (autoFill && challengeExpiresIn) {
    const seconds = Math.max(challengeExpiresIn - RENEW_BEFORE, challengeExpiresIn / 2)
    timer = setTimeout(() => {
      renew = true
      cancel()
    }, seconds * 1000)
  }
  try {
    return {
      answer: await startAuthentication({ optionsJSON, useBrowserAutofill: autoFill === true }),
    }
  } catch (error) {
    return renew && !signal?.aborted ? { renew: true } : { error }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}

interface Answer {
  readonly rpId: string | undefined
  readonly response: { readonly id?: string }
}

/**
 * Asks the server for a challenge and the user for a passkey. In autofill it goes round again
 * for each new challenge, until there is an answer or the page stops it.
 */
async function obtainAnswer(
  client: PasskeyAuthClient,
  options: SignInWithPasskeyOptions,
): Promise<Loaded<Answer>> {
  const route = ROUTES[options.use ?? 'sign-in']
  let renewing = false
  while (!options.signal?.aborted) {
    const ask = await load<AuthJson>(client, { path: route.options, method: route.method })
    if (ask.error) {
      if (!renewing || !mayPass(ask.error.status)) return ask
      await sleep(RETRY_AFTER, options.signal)
      continue
    }
    const prompted = await prompt(ask.data, options)
    if ('error' in prompted) return promptError(prompted.error)
    if ('answer' in prompted) {
      const response = prompted.answer as Answer['response']
      return { data: { rpId: ask.data.rpId, response }, error: null }
    }
    renewing = true
  }
  return promptError(new Error('The passkey prompt was stopped.'))
}

/**
 * Runs the passkey prompt and sends the answer. Pass `autoFill: true` on page load to offer
 * passkeys in the browser's autofill (the email input needs `autocomplete="username
 * webauthn"`). Autofill then waits for as long as the page is open, and asks the server for a
 * new challenge before each one ends. A passkey the server doesn't know is reported to the
 * password manager, which can stop offering it.
 */
export async function signInWithPasskey<T = unknown>(
  client: PasskeyAuthClient,
  options: SignInWithPasskeyOptions = {},
): Promise<PasskeyResult<T>> {
  const use = options.use ?? 'sign-in'
  const attempt = async (): Promise<PasskeyResult<T>> => {
    const { data, error } = await obtainAnswer(client, options)
    if (error) return { data: null, error }
    const { response, rpId } = data
    const path = ROUTES[use].verify
    const result = await client.$fetch<T>({ path, method: 'POST', body: { response } })
    const unknown = use === 'sign-in' && result.error?.code === 'PASSKEY_NOT_FOUND'
    if (unknown && rpId && response.id) await signalUnknown(rpId, response.id)
    return result
  }
  let result = await attempt()
  // A laptop that slept can answer with a challenge that ended meanwhile. Ask once more.
  if (options.autoFill && result.error?.code === 'PASSKEY_CHALLENGE_EXPIRED')
    result = await attempt()
  if (!result.error && use !== 'step-up') await client.$session.refetch()
  return result
}

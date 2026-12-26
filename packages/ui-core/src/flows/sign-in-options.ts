import { afterSignIn, type TwoFactorData } from '../after-sign-in'
import {
  type AppSignIn,
  type FlowOptions,
  httpsURL,
  post,
  returnURLs,
  type UiClient,
} from '../client'
import { baseOf, createEngine } from '../flow'
import { type OneTapNeighbor, type OneTapSettings, startOneTap } from '../one-tap'
import { canAutofillPasskeys, type SignInWithPasskey } from '../passkey'
import type { FlowBase } from '../types'

/** `options`, then `two-factor` when the account has it on, then `done`. */
export type SignInOptionsStep = 'options' | 'two-factor' | 'done'

/** Settings for {@link signInOptionsFlow}. */
export interface SignInOptionsSettings extends FlowOptions {
  readonly passkey?: SignInWithPasskey | undefined
  /** Runs a provider sign-in inside an app, such as `signInSocial` from `@authward/expo`. */
  readonly signInSocial?: AppSignIn | undefined
}

/** The ways to sign in with one press: social providers and a passkey. */
export interface SignInOptionsFlow extends FlowBase<'pending', SignInOptionsStep, TwoFactorData> {
  /**
   * Starts a sign-in with a provider and returns the address to send the browser to, or
   * `null` when it failed or the app finished it by itself. `values.pending` names the provider meanwhile.
   */
  readonly social: (provider: string) => Promise<string | null>
  /** Opens the passkey prompt. */
  readonly passkey: () => Promise<boolean>
  /**
   * Offers passkeys in the email field's autofill, where the browser can. Call it once when
   * the screen shows. It waits quietly: closing the prompt is not an error.
   */
  readonly autofill: () => Promise<boolean>
  /**
   * Shows Google One Tap while the screen shows, and returns a function that closes it. Call it
   * when the screen mounts, with the password flow beside it, and the function when it unmounts.
   * A prompt that is closed, skipped or can't load is not an error. Without settings, or on a
   * server, it does nothing.
   */
  readonly oneTap: (settings: OneTapSettings | undefined, beside?: OneTapNeighbor) => () => void
}

const PROVIDER = /^[\w-]{1,64}$/

/** Creates the flow behind the provider and passkey buttons. */
export function signInOptionsFlow(
  client: UiClient,
  options: SignInOptionsSettings = {},
): SignInOptionsFlow {
  const engine = createEngine<'pending', SignInOptionsStep, TwoFactorData>('options', {
    pending: '',
  })

  const social = async (provider: string): Promise<string | null> => {
    if (!PROVIDER.test(provider) || engine.get().status === 'submitting') return null
    let url: string | null = null
    engine.setField('pending', provider)
    await engine.run({ clearOnError: ['pending'] }, async () => {
      if (options.signInSocial) {
        return afterSignIn(client, await options.signInSocial(provider), ['pending'])
      }
      const body = { provider, ...returnURLs(options), disableRedirect: true }
      const result = await post<{ url?: string }>(client, '/sign-in/social', body)
      if (result.error) return { error: result.error }
      url = httpsURL(result.data)
      if (url) return { status: 'success' }
      return { error: { status: 0, code: 'PROVIDER_ERROR', message: '' } }
    })
    return url
  }

  const passkey = async (): Promise<boolean> => {
    const prompt = options.passkey
    if (!prompt || engine.get().status === 'submitting') return false
    engine.setField('pending', 'passkey')
    return engine.run({ clearOnError: ['pending'] }, async () =>
      afterSignIn(client, await prompt({}), ['pending']),
    )
  }

  const autofill = async (): Promise<boolean> => {
    if (!options.passkey || !(await canAutofillPasskeys())) return false
    try {
      const result = await options.passkey({ autoFill: true })
      if (result.error?.code === 'PASSKEY_PROMPT_FAILED') return false
      return engine.apply(await afterSignIn(client, result, ['pending']))
    } catch {
      return false
    }
  }

  return {
    ...baseOf(engine),
    social,
    passkey,
    autofill,
    oneTap: (settings, beside) => startOneTap(client, engine, settings, beside),
  }
}

import { afterSignIn, type TwoFactorData } from '../after-sign-in'
import { type FlowOptions, post, type UiClient, withCallback } from '../client'
import { coolingDown, createCooldown } from '../cooldown'
import { baseOf, createEngine } from '../flow'
import type { FlowBase, FlowError } from '../types'
import { email, type Rule, required } from '../validate'

/** The fields of the sign-in flow. `email` also takes a username when those are on. */
export type SignInField = 'email' | 'password'
/** `credentials`, then `two-factor` when the account has it on, then `done`. */
export type SignInStep = 'credentials' | 'two-factor' | 'done'

/** Settings for {@link signInFlow}. */
export interface SignInOptions extends FlowOptions {
  /** Accept a username too. Needs the `username` plugin. */
  readonly username?: boolean | undefined
  /** The address to start with, such as a `login_hint`. */
  readonly email?: string | null | undefined
  /** An error to start with, such as the one a provider's redirect brought back. */
  readonly error?: FlowError | null | undefined
}

/** Password sign-in. On `two-factor`, pass the state's `data` to `twoFactorFlow`. */
export interface SignInFlow extends FlowBase<SignInField, SignInStep, TwoFactorData> {
  /** Sends the email or username and the password. */
  readonly submit: () => Promise<boolean>
  /** Whether the last error can be solved by sending the verification email again. */
  readonly canResend: () => boolean
  /** Sends the verification email again, to the address that was typed. */
  readonly resendVerification: () => Promise<boolean>
  /** Starts over, such as when the second step expired. */
  readonly restart: () => void
}

const isEmail = (value: string): boolean => email(value) === null

/** Anything with an `@` must be a whole address. The rest is a username the server checks. */
const identifier: Rule = (value) =>
  required(value) ?? (value.includes('@') || value.length > 255 ? email(value) : null)

/** Creates the sign-in flow. */
export function signInFlow(client: UiClient, options: SignInOptions = {}): SignInFlow {
  const engine = createEngine<SignInField, SignInStep, TwoFactorData>('credentials', {
    email: options.email ?? '',
    password: '',
  })
  if (options.error) engine.showError(options.error)
  const cooldown = createCooldown(60, options.now)
  const typed = (): string => engine.get().values.email.trim()

  const submit = (): Promise<boolean> =>
    engine.run(
      { rules: { email: [options.username ? identifier : email], password: [required] } },
      async () => {
        const { password } = engine.get().values
        const answer = isEmail(typed())
          ? post(client, '/sign-in/email', withCallback({ email: typed(), password }, options))
          : post(client, '/sign-in/username', { username: typed(), password })
        return afterSignIn(client, await answer, ['password'])
      },
    )

  const resendVerification = (): Promise<boolean> =>
    engine.run({ rules: { email: [email] } }, async () => {
      const wait = cooldown.secondsLeft()
      if (wait > 0) return coolingDown(wait)
      const body = withCallback({ email: typed() }, options)
      const result = await post(client, '/send-verification-email', body)
      if (result.error) return { error: result.error }
      cooldown.start()
      engine.countDown(cooldown.secondsLeft)
      return { status: 'idle', notice: 'notices.verificationSent' }
    })

  return {
    ...baseOf(engine),
    submit,
    resendVerification,
    canResend: () => engine.get().error?.code === 'EMAIL_NOT_VERIFIED' && isEmail(typed()),
    restart: () => engine.goTo('credentials', null),
  }
}

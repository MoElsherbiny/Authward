import { type FlowOptions, post, sessionChanged, type UiClient, withCallback } from '../client'
import { coolingDown, createCooldown } from '../cooldown'
import { baseOf, createEngine } from '../flow'
import { passwordStrength, type Strength } from '../strength'
import type { FlowBase } from '../types'
import { email, name, password, type Rule } from '../validate'

/** The fields of the sign-up flow. */
export type SignUpField = 'name' | 'username' | 'email' | 'password' | 'confirmPassword'
/**
 * `form`, then one of: `done` (signed in), `check-email` (verify first) or `signed-up`
 * (account made, sign in next).
 */
export type SignUpStep = 'form' | 'done' | 'check-email' | 'signed-up'

/** Settings for {@link signUpFlow}. */
export interface SignUpOptions extends FlowOptions {
  /** Match the server's `minPasswordLength`. Default 15. */
  readonly minPasswordLength?: number | undefined
  /** Offer a username, which may stay empty. Needs the `username` plugin. */
  readonly username?: boolean | undefined
  /** The address to start with. */
  readonly email?: string | null | undefined
  /** Ask for the password twice. Default `true`. */
  readonly confirmPassword?: boolean | undefined
}

/** Email and password sign-up. */
export interface SignUpFlow extends FlowBase<SignUpField, SignUpStep> {
  readonly submit: () => Promise<boolean>
  /** On `check-email`, sends the verification email again, after a wait. */
  readonly resend: () => Promise<boolean>
  /** A strength estimate for the current password, for a meter. */
  readonly strength: () => Strength
}

interface SignUpResult {
  readonly user?: unknown
  readonly signedIn?: boolean
}

/** Creates the sign-up flow. */
export function signUpFlow(client: UiClient, options: SignUpOptions = {}): SignUpFlow {
  const engine = createEngine<SignUpField, SignUpStep>('form', {
    name: '',
    username: '',
    email: options.email ?? '',
    password: '',
    confirmPassword: '',
  })
  const confirm = options.confirmPassword ?? true
  const matches: Rule = (value) =>
    value === engine.get().values.password ? null : 'fields.passwordsDontMatch'

  const cooldown = createCooldown(60, options.now)
  const waitBeforeResend = (): void => {
    cooldown.start()
    engine.countDown(cooldown.secondsLeft)
  }
  const resend = (): Promise<boolean> =>
    engine.run({}, async () => {
      const wait = cooldown.secondsLeft()
      if (wait > 0) return coolingDown(wait)
      const body = withCallback({ email: engine.get().values.email.trim() }, options)
      const result = await post(client, '/send-verification-email', body)
      if (result.error) return { error: result.error }
      waitBeforeResend()
      return { notice: 'notices.verificationSent' }
    })

  const submit = (): Promise<boolean> =>
    engine.run(
      {
        rules: {
          name: [name],
          email: [email],
          password: [password(options.minPasswordLength ?? 15)],
          ...(confirm ? { confirmPassword: [matches] } : {}),
        },
      },
      async () => {
        const { values } = engine.get()
        const username = options.username ? values.username.trim() : ''
        const body = withCallback(
          {
            name: values.name.trim(),
            email: values.email.trim(),
            password: values.password,
            ...(username === '' ? {} : { username }),
          },
          options,
        )
        const result = await post<SignUpResult>(client, '/sign-up/email', body)
        if (result.error) return { error: result.error }
        const clear = ['password', 'confirmPassword'] as const
        if (result.data?.signedIn) {
          await sessionChanged(client)
          return { step: 'done', clear }
        }
        if (result.data?.user) return { step: 'signed-up', clear }
        waitBeforeResend()
        return { step: 'check-email', notice: 'notices.checkEmail', clear }
      },
    )

  return {
    ...baseOf(engine),
    submit,
    resend,
    strength: () => passwordStrength(engine.get().values.password),
  }
}

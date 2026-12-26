import { type FlowOptions, post, type UiClient, withCallback } from '../client'
import { baseOf, createEngine } from '../flow'
import { passwordStrength, type Strength } from '../strength'
import type { FlowBase } from '../types'
import { email, password, type Rule } from '../validate'

/** The field of the forgot-password flow. */
export type ForgotPasswordField = 'email'
/** `request`, then `sent`. */
export type ForgotPasswordStep = 'request' | 'sent'

/** Asks for a reset link. */
export interface ForgotPasswordFlow extends FlowBase<ForgotPasswordField, ForgotPasswordStep> {
  readonly submit: () => Promise<boolean>
}

/**
 * Creates the forgot-password flow. The server answers the same way whether or not the
 * account exists, and so does this flow: `sent` never says an account was found.
 * `callbackURL` is where the reset link lands, usually your reset page.
 */
export function forgotPasswordFlow(
  client: UiClient,
  options: FlowOptions & { readonly email?: string | null | undefined } = {},
): ForgotPasswordFlow {
  const engine = createEngine<ForgotPasswordField, ForgotPasswordStep>('request', {
    email: options.email ?? '',
  })
  const submit = (): Promise<boolean> =>
    engine.run({ rules: { email: [email] } }, async () => {
      const body = withCallback({ email: engine.get().values.email.trim() }, options, 'redirectTo')
      const result = await post(client, '/request-password-reset', body)
      if (result.error) return { error: result.error }
      return { step: 'sent', notice: 'notices.resetSent' }
    })
  return { ...baseOf(engine), submit }
}

/** The fields of the reset-password flow. */
export type ResetPasswordField = 'password' | 'confirmPassword'
/** `form`, `invalid` when the link has no usable token, then `done`. */
export type ResetPasswordStep = 'form' | 'invalid' | 'done'

/** Settings for {@link resetPasswordFlow}. */
export interface ResetPasswordOptions {
  /** The token from the reset link, usually `?token=` on your page. */
  readonly token: string | null | undefined
  /** The shortest password the form accepts. Match it to the server. Default 15. */
  readonly minPasswordLength?: number | undefined
}

/** Sets a new password from a reset link. */
export interface ResetPasswordFlow extends FlowBase<ResetPasswordField, ResetPasswordStep> {
  readonly submit: () => Promise<boolean>
  readonly strength: () => Strength
}

const TOKEN = /^[A-Za-z0-9._~-]{1,256}$/

/** Creates the reset-password flow. A missing or malformed token goes straight to `invalid`. */
export function resetPasswordFlow(
  client: UiClient,
  options: ResetPasswordOptions,
): ResetPasswordFlow {
  const token = options.token ?? ''
  const valid = TOKEN.test(token)
  const engine = createEngine<ResetPasswordField, ResetPasswordStep>(valid ? 'form' : 'invalid', {
    password: '',
    confirmPassword: '',
  })
  const matches: Rule = (value) =>
    value === engine.get().values.password ? null : 'fields.passwordsDontMatch'
  const submit = (): Promise<boolean> => {
    if (!valid) return Promise.resolve(false)
    return engine.run(
      {
        rules: {
          password: [password(options.minPasswordLength ?? 15)],
          confirmPassword: [matches],
        },
      },
      async () => {
        const body = { token, newPassword: engine.get().values.password }
        const result = await post(client, '/reset-password', body)
        const clear = ['password', 'confirmPassword'] as const
        if (result.error?.code === 'INVALID_TOKEN')
          return { step: 'invalid', status: 'idle', clear }
        if (result.error) return { error: result.error }
        return { step: 'done', notice: 'notices.passwordReset', clear }
      },
    )
  }
  return {
    ...baseOf(engine),
    submit,
    strength: () => passwordStrength(engine.get().values.password),
  }
}

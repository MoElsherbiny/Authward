import type { ClientResult } from '@authward/client'
import { type AppSignIn, type FlowOptions, post, type UiClient, withCallback } from '../client'
import { coolingDown, createCooldown } from '../cooldown'
import { baseOf, createEngine } from '../flow'
import type { FlowBase, MessageKey } from '../types'
import { email } from '../validate'

/** The field of the email link flows. */
export type EmailLinkField = 'email'
/** `request`, then `sent`. Sending again stays on `sent`. */
export type EmailLinkStep = 'request' | 'sent'

/** Sends a link by email: a magic sign-in link or a new verification email. */
export interface EmailLinkFlow extends FlowBase<EmailLinkField, EmailLinkStep> {
  /** Sends the link. Refuses quietly with a wait time while the cooldown runs. */
  readonly submit: () => Promise<boolean>
}

/** Settings for the email link flows. */
export interface EmailLinkOptions extends FlowOptions {
  /** The email to start with, such as the one a sign-in attempt used. */
  readonly email?: string | null | undefined
  /** Seconds between sends. Default 60. */
  readonly cooldown?: number | undefined
}

function emailLinkFlow(
  client: UiClient,
  path: string,
  notice: MessageKey,
  options: EmailLinkOptions,
  extra: object = {},
  send?: AppSignIn,
): EmailLinkFlow {
  const engine = createEngine<EmailLinkField, EmailLinkStep>('request', {
    email: options.email ?? '',
  })
  const cooldown = createCooldown(options.cooldown ?? 60, options.now)
  const overHttp = (address: string) =>
    post(client, path, { ...withCallback({ email: address }, options), ...extra })
  const submit = (): Promise<boolean> =>
    engine.run({ rules: { email: [email] } }, async () => {
      const wait = cooldown.secondsLeft()
      if (wait > 0) return coolingDown(wait)
      const result = await (send ?? overHttp)(engine.get().values.email.trim())
      if (result.error) return { error: result.error }
      cooldown.start()
      engine.countDown(cooldown.secondsLeft)
      return { step: 'sent', notice }
    })
  return { ...baseOf(engine), submit }
}

/** Settings for {@link magicLinkFlow}. */
export interface MagicLinkOptions extends EmailLinkOptions {
  /** Sends a link that opens an app instead, such as `signInMagicLink` from `@authward/expo`. */
  readonly signInMagicLink?:
    | ((input: { readonly email: string }) => Promise<ClientResult<unknown>>)
    | undefined
}

/** Sign in with a link sent by email. Needs the `magicLink` plugin on the server. */
export function magicLinkFlow(client: UiClient, options: MagicLinkOptions = {}): EmailLinkFlow {
  const { errorCallbackURL, signInMagicLink } = options
  const extra = errorCallbackURL === undefined ? {} : { errorCallbackURL }
  const send = signInMagicLink && ((address: string) => signInMagicLink({ email: address }))
  return emailLinkFlow(client, '/sign-in/magic-link', 'notices.magicLinkSent', options, extra, send)
}

/** Sends the verification email again, such as after `EMAIL_NOT_VERIFIED`. */
export function verifyEmailFlow(client: UiClient, options: EmailLinkOptions = {}): EmailLinkFlow {
  return emailLinkFlow(client, '/send-verification-email', 'notices.verificationSent', options)
}

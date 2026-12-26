import type { User } from '../domain/models'
import { emitEvent } from '../events/emit'
import type { AuthEventType } from '../events/types'
import { authUrl, type UrlContext } from '../http/callback-url'
import type { EmailCallback, SecurityEvent } from '../options/email-password-types'
import { issueToken } from '../verification/tokens'
import { emailChangeSubject } from '../verification/user-tokens'
import { timedSend } from './send-timing'

/**
 * Calls one of the app's email callbacks. An error is logged, never thrown, so a
 * response never shows whether an email was sent.
 */
export async function deliver<T>(
  ctx: UrlContext,
  name: string,
  callback: EmailCallback<T> | undefined,
  data: T,
): Promise<void> {
  if (callback)
    await ctx.context.background(name, () => timedSend(callback, () => callback(data, ctx.request)))
}

/**
 * Issues an email verification token and calls `sendVerificationEmail` with the link.
 * With `newEmail`, the link goes there and applies the change once opened.
 */
export async function sendVerification(
  ctx: UrlContext,
  user: User,
  options: { readonly callbackURL?: string | undefined; readonly newEmail?: string } = {},
): Promise<void> {
  const send = ctx.context.options.emailVerification?.sendVerificationEmail
  if (!send) return
  const { expiresIn } = ctx.context.resolved.emailVerification
  const target = options.newEmail ? { ...user, email: options.newEmail } : user
  const token = options.newEmail
    ? await issueToken(
        ctx.context,
        'change-email',
        await emailChangeSubject(user, options.newEmail),
        expiresIn,
      )
    : await issueToken(ctx.context, 'verify-email', user.id, expiresIn)
  const url = authUrl(ctx, '/verify-email', { token, callbackURL: options.callbackURL })
  await deliver(ctx, 'sendVerificationEmail', send, { user: target, url, token })
}

const EVENT_TYPES: Readonly<
  Record<Exclude<SecurityEvent, 'account-linked' | 'account-unlinked'>, AuthEventType | null>
> = {
  'password-changed': 'password.changed',
  'password-reset': 'password.reset',
  'email-change-requested': null,
  'email-changed': 'email.changed',
}

/** Tells the user about a change to their account, when `sendSecurityNotice` is set. */
export async function notifySecurity(
  ctx: UrlContext,
  user: User,
  event: keyof typeof EVENT_TYPES,
  newEmail?: string,
  options?: { readonly actorId?: string | undefined },
): Promise<void> {
  const type = EVENT_TYPES[event]
  if (type)
    await emitEvent(ctx, {
      type,
      userId: user.id,
      ...(options?.actorId ? { actorId: options.actorId } : {}),
      ...(newEmail === undefined ? {} : { detail: { newEmail } }),
    })
  const send = ctx.context.options.emailAndPassword?.sendSecurityNotice
  const notice = newEmail === undefined ? { user, event } : { user, event, newEmail }
  await deliver(ctx, 'sendSecurityNotice', send, notice)
}

/** Emits a linked or unlinked event, and tells the user which provider it was. */
export async function notifyAccount(
  ctx: UrlContext,
  user: User,
  event: 'account-linked' | 'account-unlinked',
  providerId: string,
): Promise<void> {
  const type = event === 'account-linked' ? 'account.linked' : 'account.unlinked'
  await emitEvent(ctx, { type, userId: user.id, detail: { providerId } })
  const send = ctx.context.options.emailAndPassword?.sendSecurityNotice
  await deliver(ctx, 'sendSecurityNotice', send, { user, event, providerId })
}

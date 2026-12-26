import { emailError } from './errors'
import { builtInLocales, localeFromRequest } from './locales/registry'
import type { EmailKind } from './locales/types'
import { renderEmail } from './render'
import type { EmailSender } from './senders/types'
import type { EmailValues, RenderOptions } from './types'

/** A user as the callbacks need it. */
interface UserLike {
  readonly email: string
  readonly name?: string | null | undefined
}

/** How long links and codes work, in minutes, as shown in the emails. */
export interface ExpiryMinutes {
  /** Default 60, the core default for `emailVerification.expiresIn`. */
  readonly verifyEmail?: number | undefined
  /** Default 30, the core default for `resetPasswordTokenExpiresIn`. */
  readonly passwordReset?: number | undefined
  /** Default 5, the magic link plugin default. */
  readonly magicLink?: number | undefined
  /** Default 5, the email OTP plugin default. */
  readonly otp?: number | undefined
  /** Default 60, the core default for email change confirmation links. */
  readonly changeEmail?: number | undefined
  /** Not shown unless set. */
  readonly deleteAccount?: number | undefined
}

/** Picks the reader's language. Return undefined to use `Accept-Language`, then English. */
export type LocalePicker = (context: {
  readonly email: string
  readonly request: Request | undefined
}) => string | undefined

/** Options for {@link authEmails}. */
export interface AuthEmailsOptions extends Omit<RenderOptions, 'locale'> {
  /** Sends each email, made with a sender such as `resendSender` or `sesSender`. */
  readonly send: EmailSender
  /** The sender, as `address` or `Name <address>`, on a domain you have verified. */
  readonly from: string
  /** The address replies go to, when it is not the sender. */
  readonly replyTo?: string | undefined
  /** A fixed language code, or a function that picks one per email. */
  readonly locale?: string | LocalePicker | undefined
  /** Keep these equal to your Authward settings, so emails state the real expiry. */
  readonly expiresIn?: ExpiryMinutes | undefined
  /** The clock, for invitation expiry. Default `() => new Date()`. */
  readonly now?: (() => Date) | undefined
}

/** The callbacks {@link authEmails} returns, named like the Authward options they fill. */
export interface AuthEmails {
  sendVerificationEmail(data: { user: UserLike; url: string }, request?: Request): Promise<void>
  sendResetPassword(data: { user: UserLike; url: string }, request?: Request): Promise<void>
  sendChangeEmailConfirmation(
    data: { user: UserLike; newEmail: string; url: string },
    request?: Request,
  ): Promise<void>
  sendDeleteAccountVerification(
    data: { user: UserLike; url: string },
    request?: Request,
  ): Promise<void>
  sendSecurityNotice(
    notice: {
      user: UserLike
      event: string
      newEmail?: string | undefined
      providerId?: string | undefined
    },
    request?: Request,
  ): Promise<void>
  sendMagicLink(data: { email: string; url: string }, request?: Request): Promise<void>
  sendVerificationOTP(data: { email: string; otp: string }, request?: Request): Promise<void>
  sendInvitationEmail(
    data: {
      email: string
      role: string
      url: string
      expiresAt: Date
      organization: { name: string }
      inviter: { name: string }
    },
    request?: Request,
  ): Promise<void>
  /** Not an Authward option: call it yourself, for example from a risk-check hook. */
  sendNewDeviceAlert(
    data: { user: UserLike; device: string; location: string; time: string; url?: string },
    request?: Request,
  ): Promise<void>
  /** Not an Authward option: call it from `deleteUser.afterDelete`. */
  sendAccountDeleted(user: UserLike, request?: Request): Promise<void>
}

const NOTICE_KINDS: Readonly<Record<string, EmailKind>> = {
  'password-changed': 'passwordChanged',
  'password-reset': 'passwordChanged',
  'email-change-requested': 'emailChangeRequested',
  'email-changed': 'emailChanged',
  'account-linked': 'accountLinked',
  'account-unlinked': 'accountUnlinked',
}

const DAY_MS = 86_400_000

/**
 * Builds every email callback Authward and its plugins take, rendered in the reader's
 * language and sent with one sender. Pass each callback to the option of the same name.
 */
export function authEmails(options: AuthEmailsOptions): AuthEmails {
  const expiry = options.expiresIn ?? {}
  const codes = [...(options.locales ?? []), ...builtInLocales].map((locale) => locale.code)
  const now = options.now ?? (() => new Date())

  function pickLocale(email: string, request: Request | undefined): string | undefined {
    if (typeof options.locale === 'string') return options.locale
    return options.locale?.({ email, request }) ?? localeFromRequest(request, codes)
  }

  async function deliver(kind: EmailKind, to: string, values: EmailValues, request?: Request) {
    const email = renderEmail(kind, values, { ...options, locale: pickLocale(to, request) })
    await options.send({
      to,
      from: options.from,
      replyTo: options.replyTo,
      subject: email.subject,
      html: email.html,
      text: email.text,
    })
  }

  const name = (user: UserLike) => user.name ?? undefined

  return {
    sendVerificationEmail: ({ user, url }, request) =>
      deliver(
        'verifyEmail',
        user.email,
        { name: name(user), url, minutes: expiry.verifyEmail ?? 60 },
        request,
      ),
    sendResetPassword: ({ user, url }, request) =>
      deliver(
        'passwordReset',
        user.email,
        { name: name(user), url, minutes: expiry.passwordReset ?? 30 },
        request,
      ),
    sendChangeEmailConfirmation: ({ user, newEmail, url }, request) =>
      deliver(
        'changeEmailConfirmation',
        user.email,
        { name: name(user), newEmail, url, minutes: expiry.changeEmail ?? 60 },
        request,
      ),
    sendDeleteAccountVerification: ({ user, url }, request) =>
      deliver(
        'deleteAccount',
        user.email,
        { name: name(user), url, minutes: expiry.deleteAccount },
        request,
      ),
    sendSecurityNotice: ({ user, event, newEmail, providerId }, request) => {
      const kind = Object.hasOwn(NOTICE_KINDS, event) ? NOTICE_KINDS[event] : undefined
      if (!kind) throw emailError('EMAIL_INVALID_VALUES', 'Unknown security notice.')
      return deliver(
        kind,
        user.email,
        { name: name(user), newEmail, provider: providerId },
        request,
      )
    },
    sendMagicLink: ({ email, url }, request) =>
      deliver('magicLink', email, { url, minutes: expiry.magicLink ?? 5 }, request),
    sendVerificationOTP: ({ email, otp }, request) =>
      deliver('otp', email, { code: otp, minutes: expiry.otp ?? 5 }, request),
    sendInvitationEmail: (data, request) => {
      const days = Math.max(1, Math.ceil((data.expiresAt.getTime() - now().getTime()) / DAY_MS))
      const values = {
        url: data.url,
        days,
        role: data.role,
        inviterName: data.inviter.name,
        organizationName: data.organization.name,
      }
      return deliver('invitation', data.email, values, request)
    },
    sendNewDeviceAlert: ({ user, ...values }, request) =>
      deliver('newDevice', user.email, { name: name(user), ...values }, request),
    sendAccountDeleted: (user, request) =>
      deliver('accountDeleted', user.email, { name: name(user) }, request),
  }
}

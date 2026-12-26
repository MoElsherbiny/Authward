export {
  type AuthEmails,
  type AuthEmailsOptions,
  authEmails,
  type ExpiryMinutes,
  type LocalePicker,
} from './callbacks'
export { EMAIL_ERROR_CODES, type EmailErrorCode } from './errors'
export { cleanValue, escapeHtml, safeLink } from './escape'
export { ar } from './locales/ar'
export { en } from './locales/en'
export {
  builtInLocales,
  defineLocale,
  type LocaleInput,
  localeFromRequest,
  resolveLocale,
} from './locales/registry'
export type {
  CommonWording,
  EmailKind,
  EmailWording,
  LocaleDefinition,
  LocaleMessages,
} from './locales/types'
export { renderEmail } from './render'
export {
  type CloudflareEmailOptions,
  cloudflareBindingSender,
  cloudflareEmailSender,
  type SendEmailBinding,
} from './senders/cloudflare'
export { type NodemailerTransport, nodemailerSender } from './senders/nodemailer'
export {
  type PostmarkOptions,
  postmarkSender,
  type ResendOptions,
  resendSender,
  type SendgridOptions,
  sendgridSender,
} from './senders/providers'
export { limitPerRecipient, type RecipientLimitOptions } from './senders/rate-limit'
export { type SesOptions, sesSender } from './senders/ses'
export type { AwsCredentials } from './senders/sigv4'
export type { EmailFetch, EmailMessage, EmailSender, HttpSenderOptions } from './senders/types'
export type { EmailBrand, EmailValues, RenderedEmail, RenderOptions } from './types'

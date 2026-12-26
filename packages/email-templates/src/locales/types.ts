/** Every email this package can render. */
export type EmailKind =
  | 'verifyEmail'
  | 'magicLink'
  | 'otp'
  | 'passwordReset'
  | 'invitation'
  | 'newDevice'
  | 'passwordChanged'
  | 'emailChangeRequested'
  | 'changeEmailConfirmation'
  | 'emailChanged'
  | 'accountLinked'
  | 'accountUnlinked'
  | 'deleteAccount'
  | 'accountDeleted'

/**
 * The wording of one email. `{name}`-style placeholders are filled from the values passed
 * to `renderEmail`, after the values are escaped.
 */
export interface EmailWording {
  readonly subject: string
  /** The preview line most inboxes show beside the subject. */
  readonly preheader: string
  readonly heading: string
  /** The paragraphs of the email, in order. */
  readonly body: readonly string[]
  /** The button label, for emails with a link. */
  readonly action?: string | undefined
  /** How long the link or code works. Shown only when `minutes` is passed. */
  readonly expiry?: string | undefined
  /** A closing line, such as what to do if the user did not ask for the email. */
  readonly footnote?: string | undefined
}

/** Wording shared by every email. */
export interface CommonWording {
  /** The greeting with a name, such as `Hi {name},`. */
  readonly greeting: string
  /** The greeting when the user has no name. */
  readonly greetingNoName: string
  /** Shown under the button, before the raw link. */
  readonly linkFallback: string
  /** The footer, such as `Sent by {appName}`. */
  readonly footer: string
}

/** Every string of one language. */
export interface LocaleMessages {
  readonly common: CommonWording
  readonly emails: { readonly [K in EmailKind]: EmailWording }
}

/** A language the templates can be rendered in. */
export interface LocaleDefinition {
  /** A BCP 47 code such as `en`, `ar` or `pt-BR`. */
  readonly code: string
  /** The writing direction. */
  readonly dir: 'ltr' | 'rtl'
  readonly messages: LocaleMessages
  /** The CSS font stack. Default: a system stack that covers the language. */
  readonly fontFamily?: string | undefined
}

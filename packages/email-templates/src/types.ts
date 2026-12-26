import type { EmailKind, LocaleDefinition } from './locales/types'

/** Colors and logo for every email. */
export interface EmailBrand {
  /** The button and accent color, as a hex color such as `#0f62fe`. Default black. */
  readonly color?: string | undefined
  /** An https URL of the logo shown above the heading. */
  readonly logoUrl?: string | undefined
}

/** Settings shared by every email. */
export interface RenderOptions {
  /** Your product name, shown in subjects and the footer. */
  readonly appName: string
  /** The language code, such as `ar` or `en-GB`. Default English. */
  readonly locale?: string | undefined
  /** Extra or replacement languages, made with `defineLocale`. */
  readonly locales?: readonly LocaleDefinition[] | undefined
  /** Your name, logo and colors for the emails. */
  readonly brand?: EmailBrand | undefined
  /** When set, every link must point at one of these origins. */
  readonly trustedOrigins?: readonly string[] | undefined
}

/** The values one email needs. Which ones depends on the kind of email. */
export interface EmailValues {
  /** The user's name, for the greeting. */
  readonly name?: string | undefined
  /** The link behind the button. Required for emails with a button. */
  readonly url?: string | undefined
  /** The one-time code, for `otp`. */
  readonly code?: string | undefined
  /** How long the link or code works, in minutes. */
  readonly minutes?: number | undefined
  /** How long an invitation works, in days. */
  readonly days?: number | undefined
  readonly inviterName?: string | undefined
  readonly organizationName?: string | undefined
  readonly role?: string | undefined
  /** The device of a new sign-in, such as `Chrome on macOS`. */
  readonly device?: string | undefined
  /** The rough place of a new sign-in, such as `Cairo, Egypt`. */
  readonly location?: string | undefined
  /** When a new sign-in happened, already formatted for the reader. */
  readonly time?: string | undefined
  /** The new address, for email change notices. */
  readonly newEmail?: string | undefined
  /** The sign-in provider that was linked or removed, such as `github`. */
  readonly provider?: string | undefined
}

/** A rendered email, ready for any sender. */
export interface RenderedEmail {
  readonly kind: EmailKind
  /** The language code the email was rendered in. */
  readonly locale: string
  readonly subject: string
  readonly html: string
  readonly text: string
}

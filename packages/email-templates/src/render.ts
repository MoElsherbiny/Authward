import { emailError } from './errors'
import { carriesLink, cleanName, cleanValue, fill, safeLink } from './escape'
import { type EmailParts, renderHtml, renderText } from './layout'
import { builtInLocales, checkFontFamily, resolveLocale } from './locales/registry'
import type { EmailKind, LocaleDefinition } from './locales/types'
import type { EmailValues, RenderedEmail, RenderOptions } from './types'

const NEEDS_LINK: ReadonlySet<EmailKind> = new Set([
  'verifyEmail',
  'magicLink',
  'passwordReset',
  'invitation',
  'changeEmailConfirmation',
  'deleteAccount',
])
const CODE = /^[A-Za-z0-9-]{4,16}$/
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/
const DEFAULT_FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans', Arial, sans-serif"

function allLocales(options: RenderOptions): readonly LocaleDefinition[] {
  // Custom locales come first so they can replace a built-in language.
  return [...(options.locales ?? []), ...builtInLocales]
}

function wholeNumber(value: number | undefined, label: string): string | undefined {
  if (value === undefined) return undefined
  if (!Number.isInteger(value) || value < 1 || value > 100_000) {
    throw emailError('EMAIL_INVALID_VALUES', `${label} must be a whole number above 0.`)
  }
  return String(value)
}

function checkedLink(kind: EmailKind, values: EmailValues, options: RenderOptions) {
  if (values.url === undefined) {
    if (NEEDS_LINK.has(kind)) throw emailError('EMAIL_INVALID_VALUES', `${kind} needs a url.`)
    return undefined
  }
  return safeLink(values.url, options.trustedOrigins)
}

function checkedCode(kind: EmailKind, code: string | undefined): string | undefined {
  if (kind !== 'otp') return undefined
  if (code === undefined || !CODE.test(code)) {
    throw emailError('EMAIL_INVALID_VALUES', 'otp needs a code of 4 to 16 letters or digits.')
  }
  return code
}

function brandColor(color: string | undefined): string {
  if (color === undefined) return '#18181b'
  if (!HEX.test(color)) throw emailError('EMAIL_INVALID_VALUES', 'brand.color must be a hex color.')
  return color
}

/**
 * Renders one email in the reader's language, as a subject, an HTML body and a plain-text
 * body. Values are cleaned and escaped, and links are checked, so user-supplied names can't
 * inject markup or headers.
 */
export function renderEmail(
  kind: EmailKind,
  values: EmailValues,
  options: RenderOptions,
): RenderedEmail {
  const locale = resolveLocale(allLocales(options), options.locale)
  const fontFamily = checkFontFamily(locale.fontFamily) ?? DEFAULT_FONT
  if (!Object.hasOwn(locale.messages.emails, kind)) {
    throw emailError('EMAIL_INVALID_VALUES', 'Unknown email kind.')
  }
  const wording = locale.messages.emails[kind]
  const common = locale.messages.common
  const url = checkedLink(kind, values, options)
  const code = checkedCode(kind, values.code)
  const logoUrl = options.brand?.logoUrl === undefined ? undefined : safeLink(options.brand.logoUrl)
  // A greeting works without a name, so one that carries a link is left out altogether.
  const name = values.name === undefined || carriesLink(values.name) ? '' : cleanName(values.name)
  const typed = (value: string | undefined) => (value === undefined ? undefined : cleanName(value))
  const defang = (value: string | undefined) =>
    value === undefined ? undefined : cleanName(value, 120)
  const filled: Record<string, string | undefined> = {
    appName: options.appName,
    name,
    code,
    minutes: wholeNumber(values.minutes, 'minutes'),
    days: wholeNumber(values.days, 'days'),
    inviterName: typed(values.inviterName),
    organizationName: typed(values.organizationName),
    role: defang(values.role),
    device: defang(values.device),
    location: defang(values.location),
    time: values.time,
    newEmail: values.newEmail,
    provider: defang(values.provider),
  }
  const text = (template: string) => fill(template, filled, (value) => cleanValue(value))
  const parts: EmailParts = {
    lang: locale.code,
    dir: locale.dir,
    fontFamily,
    color: brandColor(options.brand?.color),
    logoUrl,
    appName: cleanValue(options.appName),
    preheader: text(wording.preheader),
    heading: text(wording.heading),
    greeting: name === '' ? text(common.greetingNoName) : text(common.greeting),
    paragraphs: wording.body.map(text),
    action: url && wording.action ? { label: text(wording.action), url } : undefined,
    linkFallback: text(common.linkFallback),
    code,
    expiry: shownExpiry(wording.expiry, filled, text),
    footnote: wording.footnote === undefined ? undefined : text(wording.footnote),
    footer: text(common.footer),
  }
  return {
    kind,
    locale: locale.code,
    subject: cleanValue(text(wording.subject), 200),
    html: renderHtml(parts),
    text: renderText(parts),
  }
}

function shownExpiry(
  template: string | undefined,
  filled: Readonly<Record<string, string | undefined>>,
  text: (template: string) => string,
): string | undefined {
  if (template === undefined) return undefined
  const needs = template.includes('{days}') ? filled.days : filled.minutes
  return needs === undefined ? undefined : text(template)
}

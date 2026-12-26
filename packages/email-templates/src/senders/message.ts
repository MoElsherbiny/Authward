import { emailError } from '../errors'
import type { EmailMessage } from './types'

// A deliberately strict check: one address, no spaces, no line breaks, no angle brackets.
const ADDRESS = /^[^\s@<>()",;:\\[\]]{1,64}@[^\s@<>()",;:\\[\]]{1,253}$/
const NAMED = /^([^<>\r\n\u2028\u2029",;:\\()@]{0,100}?)[ \t]*<([^<>\s]+)>$/
// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
const CONTROL_CHARS = /[\x00-\x1f\x7f]/
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/
const BLOCKED_HEADERS = new Set(['to', 'from', 'cc', 'bcc', 'subject', 'reply-to', 'sender'])

/** An address split into its parts. */
export interface ParsedAddress {
  readonly email: string
  readonly name: string | undefined
}

function formatAddress(parsed: ParsedAddress): string {
  return parsed.name ? `${parsed.name} <${parsed.email}>` : parsed.email
}

/** Splits `Name <address>` or a bare address, and refuses anything else. */
export function parseAddress(value: string, field: string): ParsedAddress {
  if (typeof value !== 'string' || CONTROL_CHARS.test(value)) {
    throw emailError('EMAIL_INVALID_MESSAGE', `The ${field} address contains invalid characters.`)
  }
  const trimmed = value.trim()
  if (field === 'to') {
    if (!ADDRESS.test(trimmed)) {
      throw emailError('EMAIL_INVALID_MESSAGE', `The ${field} address is not valid.`)
    }
    return { email: trimmed, name: undefined }
  }
  const named = NAMED.exec(trimmed)
  const email = named ? (named[2] ?? '') : trimmed
  if (!ADDRESS.test(email)) {
    throw emailError('EMAIL_INVALID_MESSAGE', `The ${field} address is not valid.`)
  }
  const name = named?.[1]?.trim()
  return { email, name: name === '' ? undefined : name }
}

function normalizeHeaders(
  raw: EmailMessage['headers'],
): Readonly<Record<string, string>> | undefined {
  if (raw === undefined) return undefined
  const clean: Record<string, string> = {}
  for (const [name, value] of Object.entries(raw)) {
    if (!HEADER_NAME.test(name) || BLOCKED_HEADERS.has(name.toLowerCase())) {
      throw emailError('EMAIL_INVALID_MESSAGE', `"${name}" cannot be set as a header.`)
    }
    if (typeof value !== 'string' || CONTROL_CHARS.test(value)) {
      throw emailError('EMAIL_INVALID_MESSAGE', 'Header values cannot contain control characters.')
    }
    clean[name] = value
  }
  return clean
}

/** Checks a message before it leaves and returns normalized fields, preventing header injection. */
export function checkMessage(message: EmailMessage): EmailMessage {
  const to = parseAddress(message.to, 'to')
  const from = parseAddress(message.from, 'from')
  const replyTo =
    message.replyTo === undefined ? undefined : parseAddress(message.replyTo, 'reply-to')
  if (typeof message.subject !== 'string' || CONTROL_CHARS.test(message.subject)) {
    throw emailError('EMAIL_INVALID_MESSAGE', 'The subject cannot contain control characters.')
  }
  return {
    to: to.email,
    from: formatAddress(from),
    replyTo: replyTo === undefined ? undefined : formatAddress(replyTo),
    subject: message.subject,
    html: message.html,
    text: message.text,
    headers: normalizeHeaders(message.headers),
  }
}

/** Refuses an empty or non-string secret, so a missing environment variable fails early. */
export function requireSecret(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw emailError('EMAIL_INVALID_MESSAGE', `${label} is missing.`)
  }
  return value
}

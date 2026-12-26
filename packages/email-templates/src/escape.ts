import { emailError } from './errors'

const HTML_ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Escapes text for HTML element content and quoted attribute values. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char)
}

// Control characters, line breaks and bidirectional overrides: none belong in a name or a
// subject, and line breaks in a subject are how header injection starts.
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g

/**
 * Makes a user-supplied value safe to show: removes control characters, line breaks and
 * bidirectional overrides, squeezes spaces and cuts it to `max` characters.
 */
export function cleanValue(value: string, max = 120): string {
  const flat = value.replace(UNSAFE_CHARS, ' ').replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : flat
}

const NAME_LENGTH = 40
// Mail apps turn these into links: a scheme, a domain such as `evil.example`, or an IP address.
// The other full stops are the ones browsers read as a dot in a domain.
const DOT = '[.\\u3002\\uff0e\\uff61]'
const SCHEME = /\b[a-z][a-z0-9+.-]*:\/*(?=\S)|\/\/+/giu
const DOMAIN_DOT = new RegExp(`(?<=[\\p{L}\\p{N}])${DOT}(?=[\\p{L}\\p{N}-]{2,}|\\d)`, 'gu')

/**
 * Makes a name someone typed safe to put in an email to a third person. Anyone can sign up with
 * another person's address, so a name must not carry a message with a web address into their
 * inbox: links lose the parts that make them links, and long names are cut to 40 characters.
 */
export function cleanName(value: string, max: number = NAME_LENGTH): string {
  const flat = cleanValue(value, 1000)
  const plain = flat
    .replace(SCHEME, ' ')
    .replace(DOMAIN_DOT, ' ')
    .replace(/[/\\]+/g, ' ')
  return cleanValue(plain, max)
}

/** Whether a name holds something a mail app would turn into a link. */
export function carriesLink(value: string): boolean {
  return new RegExp(SCHEME).test(value) || new RegExp(DOMAIN_DOT).test(value)
}

/** Replaces `{key}` placeholders with values, passing each value through `encode`. */
export function fill(
  template: string,
  values: Readonly<Record<string, string | undefined>>,
  encode: (value: string) => string,
): string {
  return template.replace(/\{([a-zA-Z]+)\}/g, (_, key: string) => {
    const value = Object.hasOwn(values, key) ? values[key] : undefined
    return value === undefined ? '' : encode(value)
  })
}

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

/**
 * Checks a link before it goes into an email. It must be https (http only for localhost),
 * carry no user name or password and, when `trustedOrigins` is given, point at one of them.
 * Returns the normalized link.
 */
export function safeLink(value: string, trustedOrigins?: readonly string[]): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw emailError('EMAIL_LINK_NOT_ALLOWED', 'The email link is not a valid URL.')
  }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url.hostname))
  if (!secure || url.username !== '' || url.password !== '') {
    throw emailError('EMAIL_LINK_NOT_ALLOWED', 'The email link must be an https URL.')
  }
  if (trustedOrigins && !trustedOrigins.some((origin) => sameOrigin(origin, url))) {
    throw emailError('EMAIL_LINK_NOT_ALLOWED', 'The email link points outside the trusted origins.')
  }
  return url.href
}

function sameOrigin(origin: string, url: URL): boolean {
  try {
    return new URL(origin).origin === url.origin
  } catch {
    return false
  }
}

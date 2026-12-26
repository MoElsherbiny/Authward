const SENSITIVE =
  /pass(word|phrase)?|secret|token|cookie|authorization|otp|code|hash|salt|key|credential|signature|jwt|bearer|recovery/i
// Bounded and unambiguous, so long hostile text can't make the match slow.
const EMAIL =
  /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{0,63}@([A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24})/g
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this finds.
const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/g

function escapeControl(char: string): string {
  return `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`
}

/** The value that replaces anything sensitive in logs. */
export const REDACTED = '[REDACTED]'

/**
 * Hides personal data and tokens inside free text: emails keep their first letter and
 * domain (`m***@example.com`), and JWTs and Bearer or Basic credentials are removed.
 * Line breaks and other control characters are escaped, so text from a request can't
 * forge a log line.
 */
export function redactText(text: string): string {
  return text
    .replace(JWT, REDACTED)
    .replace(BEARER, `$1 ${REDACTED}`)
    .replace(EMAIL, '$1***@$2')
    .replace(CONTROL, escapeControl)
}

/**
 * Copies a value for logging. Fields named like secrets (`password`, `token`, `cookie`,
 * `authorization` and more) become `[REDACTED]` at any depth, and every string has
 * emails masked and tokens removed.
 */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[Truncated]'
  if (typeof value === 'string') return redactText(value)
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1))
  if (value instanceof Error) return { name: value.name, message: redactText(value.message) }
  if (value === null || typeof value !== 'object') return value
  const result: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    result[key] = SENSITIVE.test(key) ? REDACTED : redact(item, depth + 1)
  }
  return result
}

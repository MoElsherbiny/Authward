import { bytesToBase64Url } from '../crypto/encoding'
import { randomBytes } from '../crypto/random'
import { readEnv } from './env'
import { fail } from './fail'

const MIN_SECRET_LENGTH = 32
const MIN_UNIQUE_CHARS = 8
const CLI_FLAG = Symbol.for('authward.cli')
const PLACEHOLDERS = [
  'secret',
  'changeme',
  'change-me',
  'your-secret',
  'better-auth-secret',
  'authward-secret',
]

/** Checks the secret is long, random-looking and not a known placeholder. */
export function resolveSecret(secret: string | undefined): string {
  const value = secret ?? readEnv('AUTH_SECRET')
  if (!value) {
    if ((globalThis as Record<symbol, unknown>)[CLI_FLAG] === true)
      return bytesToBase64Url(randomBytes(32))
    fail(
      'secret',
      'set it, or set the AUTH_SECRET environment variable. Run `npx @authward/cli secret` to make one.',
    )
  }
  return checkSecret('secret', value)
}

/** Checks one secret, naming the option it came from in any error. */
export function checkSecret(field: string, value: string): string {
  if (typeof value !== 'string' || value.length < MIN_SECRET_LENGTH)
    fail(field, `use at least ${MIN_SECRET_LENGTH} characters.`)
  const lower = value.toLowerCase()
  if (PLACEHOLDERS.some((word) => lower.includes(word)))
    fail(field, 'it looks like a placeholder. Use random characters.')
  if (new Set(value).size < MIN_UNIQUE_CHARS)
    fail(field, 'it repeats too few characters to be random.')
  return value
}

/** Checks each retired secret like the current one, from the option or `AUTH_PREVIOUS_SECRETS`. */
export function resolvePreviousSecrets(previous: readonly string[] | undefined): string[] {
  const values =
    previous ??
    (readEnv('AUTH_PREVIOUS_SECRETS') ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter((value) => value.length > 0)
  if (!Array.isArray(values)) fail('previousSecrets', 'pass an array of strings.')
  return values.map((value, index) => checkSecret(`previousSecrets[${index}]`, value))
}

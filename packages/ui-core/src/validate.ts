import type { MessageKey } from './types'

/** A check for one field. Returns a message key, or `null` when the value is fine. */
export type Rule = (value: string) => MessageKey | null

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/
const CODE = /^[A-Za-z0-9-]{4,32}$/

/** The field must not be blank. */
export const required: Rule = (value) => (value.trim() === '' ? 'fields.required' : null)

/** The field must look like an email address. The server makes the final call. */
export const email: Rule = (value) => {
  const trimmed = value.trim()
  if (trimmed === '') return 'fields.required'
  return trimmed.length <= 255 && EMAIL.test(trimmed) ? null : 'fields.invalidEmail'
}

/** A password of at least `min` characters and at most 1024. */
export function password(min = 15): Rule {
  return (value) => {
    if (value === '') return 'fields.required'
    if (Array.from(value).length < min) return 'fields.passwordTooShort'
    return Array.from(value).length > 1024 ? 'fields.passwordTooLong' : null
  }
}

/** A one-time code: letters, digits and dashes, 4 to 32 long. Spaces are ignored. */
export const code: Rule = (value) => {
  const cleaned = cleanCode(value)
  if (cleaned === '') return 'fields.required'
  return CODE.test(cleaned) ? null : 'fields.invalidCode'
}

/** Removes the spaces, dots, dashes and brackets people write phone numbers with. */
export function cleanPhone(value: string): string {
  return value.trim().replace(/[\s().-]/g, '')
}

/** A phone number with its country code, such as `+20 100 123 4567` (E.164). */
export const phone: Rule = (value) => {
  const cleaned = cleanPhone(value)
  if (cleaned === '') return 'fields.required'
  return /^\+[1-9]\d{6,14}$/.test(cleaned) ? null : 'fields.invalidPhone'
}

/** Removes the spaces people type or paste into codes. */
export function cleanCode(value: string): string {
  return value.replace(/\s+/g, '')
}

/** A display name, 1 to 255 characters. */
export const name: Rule = (value) => {
  const trimmed = value.trim()
  if (trimmed === '') return 'fields.required'
  return trimmed.length > 255 ? 'fields.nameTooLong' : null
}

/** Runs each field's rules and keeps the first problem per field. */
export function check<F extends string>(
  values: Readonly<Record<F, string>>,
  rules: Partial<Record<F, readonly Rule[]>>,
): Partial<Record<F, MessageKey>> {
  const errors: Partial<Record<F, MessageKey>> = {}
  for (const field of Object.keys(rules) as F[]) {
    for (const rule of rules[field] ?? []) {
      const problem = rule(values[field])
      if (problem) {
        errors[field] = problem
        break
      }
    }
  }
  return errors
}

/**
 * Keeps a post-sign-in redirect on the app. Only same-origin paths and origins in
 * `allowed` pass, so a crafted `?redirect=` link can't send users to another site.
 */
export function safeRedirect(
  target: string | null | undefined,
  fallback = '/',
  allowed: readonly string[] = [],
): string {
  if (!target || target.length > 2048) return fallback
  if (target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/\\')) {
    // Browsers drop tabs and newlines, so `/\t/evil.com` would become `//evil.com`.
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point
    return /[\u0000-\u001f\u007f\\]/.test(target) ? fallback : target
  }
  try {
    const url = new URL(target)
    const okScheme = url.protocol === 'https:' || url.protocol === 'http:'
    return okScheme && !url.username && !url.password && allowed.includes(url.origin)
      ? url.toString()
      : fallback
  } catch {
    return fallback
  }
}

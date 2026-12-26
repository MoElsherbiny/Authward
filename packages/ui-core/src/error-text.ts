import type { FlowError } from './types'

type Values = Readonly<Record<string, string | number>>
type Translate = (key: string, values?: Values) => string

/**
 * The text for an error. A long wait reads in minutes. It stays the same while the wait
 * counts down, so screen readers hear it once.
 */
export function errorText(t: Translate, error: FlowError, values: Values = {}): string {
  const seconds = error.retryAfter ?? 60
  const long = error.message === 'errors.rateLimited' && seconds > 90
  return long
    ? t('errors.rateLimitedMinutes', { count: Math.ceil(seconds / 60), ...values })
    : t(String(error.message), { seconds, ...values })
}

/** Seconds as a clock, such as `0:45` or `14:05`. */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** The wait that is left, for a line people can watch, or `null` when there is none. */
export function retryText(t: Translate, error: FlowError | null): string | null {
  return error?.retryIn ? t('labels.retryIn', { time: clock(error.retryIn) }) : null
}

/** What a permission is called, falling back to its own name for the ones your API defines. */
export function scopeText(t: Translate, scope: string): string {
  const key = `scopes.${scope}`
  const text = t(key)
  return text === key ? scope : text
}

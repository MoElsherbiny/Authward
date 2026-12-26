import { AuthwardError } from '@authward/core'

/** Options for {@link multiSession}. */
export interface MultiSessionOptions {
  /** Accounts one browser can hold at once. Default 5, from 1 to 10. */
  readonly maximumSessions?: number
}

/** The checked options. */
export interface MultiSessionSettings {
  readonly maximumSessions: number
}

/** The most device cookies read from one request, whatever the options say. */
export const SCAN_LIMIT = 10

/** Checks the options. Throws `INTERNAL_ERROR` at startup when they are out of range. */
export function resolveMultiSession(options: MultiSessionOptions): MultiSessionSettings {
  const maximumSessions = options.maximumSessions ?? 5
  if (!Number.isInteger(maximumSessions) || maximumSessions < 1 || maximumSessions > SCAN_LIMIT)
    throw new AuthwardError('INTERNAL_ERROR', {
      message: `multiSession: maximumSessions must be a whole number from 1 to ${SCAN_LIMIT}`,
    })
  return { maximumSessions }
}

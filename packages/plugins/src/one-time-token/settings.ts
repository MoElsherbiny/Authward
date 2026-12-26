import { AuthwardError } from '@authward/core'

/** Options for {@link oneTimeToken}. */
export interface OneTimeTokenOptions {
  /** Seconds a token works. Default 180, from 30 to 900. */
  readonly expiresIn?: number
  /** Only your server can make tokens, with `auth.api.generateOneTimeToken`. Default false. */
  readonly serverOnly?: boolean
}

/** The checked options. */
export interface OneTimeTokenSettings {
  readonly expiresIn: number
  readonly serverOnly: boolean
}

/** Checks the options. Throws `INTERNAL_ERROR` at startup when they are out of range. */
export function resolveOneTimeToken(options: OneTimeTokenOptions): OneTimeTokenSettings {
  const expiresIn = options.expiresIn ?? 180
  if (!Number.isInteger(expiresIn) || expiresIn < 30 || expiresIn > 900)
    throw new AuthwardError('INTERNAL_ERROR', {
      message: 'oneTimeToken: expiresIn must be a whole number of seconds from 30 to 900',
    })
  return { expiresIn, serverOnly: options.serverOnly === true }
}

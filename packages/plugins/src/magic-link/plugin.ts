import type { AuthPlugin } from '@authward/core'
import { otpSchema } from '../shared/otp'
import { type MagicLinkEndpoints, magicLinkEndpoints } from './endpoints'
import { resolveMagicLink } from './service'
import type { MagicLinkOptions } from './types'

/**
 * Passwordless sign-in by email link. The link works once, for five minutes by default, and
 * only a hash of it is stored. Opened in the browser that asked for it, it signs in at once;
 * opened anywhere else, it asks first, so mail scanners can't use it up and a forwarded link
 * can't sign someone in unasked. Each address gets at most `maxLinksPerHour` links. Asking for a link never says whether the email has an
 * account.
 * @example
 * magicLink({ sendMagicLink: ({ email, url }) => sendEmail(email, 'Your sign-in link', url) })
 */
export function magicLink(options: MagicLinkOptions): AuthPlugin<MagicLinkEndpoints> {
  const settings = resolveMagicLink(options)
  return {
    id: 'magic-link',
    schema: otpSchema,
    endpoints: magicLinkEndpoints(settings),
    rateLimit: [{ path: '/sign-in/magic-link', window: 60, max: 3 }],
  }
}

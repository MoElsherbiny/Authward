import {
  type AuthContext,
  type AuthPlugin,
  clientIpOf,
  type HookContext,
  rateLimitKey,
} from '@authward/core'
import { PLUGIN_ERROR_CODES, pluginError } from '../shared/errors'
import { otpSchema } from '../shared/otp'
import { takeFromBudget, usedBudget } from '../shared/throttle'
import type { CaptchaOptions } from './types'
import { passes, verifyCaptcha } from './verify'

/** The header the browser sends the captcha token in. */
export const CAPTCHA_HEADER = 'x-captcha-response'

const ALWAYS = [
  '/sign-up/email',
  '/sign-up/username',
  '/sign-in/anonymous',
  '/passkey/request-sign-up',
  '/request-password-reset',
  '/send-verification-email',
  '/sign-in/magic-link',
  '/email-otp/send-verification-otp',
  '/phone-number/send-otp',
  '/phone-number/request-password-reset',
]
const SIGN_IN = [
  '/sign-in/email',
  '/sign-in/username',
  '/sign-in/phone-number',
  '/sign-in/email-otp',
  '/email-otp/verify-email',
  '/email-otp/reset-password',
  '/phone-number/verify',
  '/phone-number/reset-password',
  '/two-factor/verify',
]
const WINDOW_SECONDS = 900
/** A wrong password, or a wrong code in the first or second step. */
const FAILURES = new Set(['sign-in.failed', 'sign-in.challenge-failed'])
/** Counting on past this changes nothing, and it fits every database's number column. */
const COUNT_LIMIT = 1_000_000

/** One client's counter. An IPv6 client holds a whole /64, so those count together. */
const counterKey = (ip: string): string => `captcha:${rateLimitKey(ip)}`

const ipOf = (context: AuthContext, headers: Headers, request?: Request): string | null =>
  clientIpOf({ context, headers, request })

/**
 * Bot protection with Cloudflare Turnstile, hCaptcha or Google reCAPTCHA. Sign-up, password
 * reset and code requests always need a token in the `x-captcha-response` header. Sign-in
 * needs one only after an IP has entered a few wrong passwords or codes, so real people rarely see
 * a captcha. The check runs before the password is looked at, so it reveals nothing.
 * @example
 * captcha({ provider: 'cloudflare-turnstile', secretKey: env.TURNSTILE_SECRET_KEY })
 */
export function captcha(options: CaptchaOptions): AuthPlugin {
  const always = new Set(options.endpoints ?? ALWAYS)
  const signIn = new Set(options.signInEndpoints ?? SIGN_IN)
  const threshold = options.failedSignInsBeforeCaptcha ?? 3

  const needsToken = async (ctx: HookContext): Promise<boolean> => {
    if (ctx.method !== 'POST') return false
    if (always.has(ctx.path)) return true
    if (!signIn.has(ctx.path)) return false
    if (threshold <= 0) return true
    const ip = ipOf(ctx.context, ctx.headers, ctx.request)
    if (!ip) {
      ctx.context.logger.warn(
        'captcha: client IP is unknown; requiring a captcha token. Configure advanced.ipAddressHeaders to count failed sign-ins per IP.',
      )
      return true
    }
    return (await usedBudget(ctx.context, counterKey(ip))) >= threshold
  }

  return {
    id: 'captcha',
    schema: otpSchema,
    $ERROR_CODES: PLUGIN_ERROR_CODES,
    init(context) {
      if (threshold > 0 && context.resolved.ipAddressHeaders.length === 0)
        context.logger.warn(
          'captcha: advanced.ipAddressHeaders is empty. Sign-in captcha requires a client IP to count failed attempts.',
        )
    },
    async onEvent(event, context) {
      if (!FAILURES.has(event.type) || !event.ipAddress || !context) return
      await takeFromBudget(context, counterKey(event.ipAddress), COUNT_LIMIT, WINDOW_SECONDS)
    },
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.method === 'POST' && (always.has(ctx.path) || signIn.has(ctx.path)),
          async handler(ctx) {
            if (!(await needsToken(ctx))) return undefined
            const token = ctx.headers.get(CAPTCHA_HEADER)
            if (!token) throw pluginError('CAPTCHA_REQUIRED')
            const ip = ipOf(ctx.context, ctx.headers, ctx.request)
            const result = await verifyCaptcha(options, token, ip)
            if (!passes(options, result)) throw pluginError('CAPTCHA_FAILED')
            return undefined
          },
        },
      ],
    },
  }
}

import type { CaptchaOptions, CaptchaProvider, CaptchaResult } from './types'

const VERIFY_URLS: Readonly<Record<CaptchaProvider, string>> = {
  'cloudflare-turnstile': 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  hcaptcha: 'https://api.hcaptcha.com/siteverify',
  'google-recaptcha': 'https://www.google.com/recaptcha/api/siteverify',
}

/**
 * Asks the captcha service whether a token is real. Any failure to reach the service counts
 * as a failed check, so an outage can't be used to skip the captcha.
 */
export async function verifyCaptcha(
  options: CaptchaOptions,
  token: string,
  ip: string | null,
): Promise<CaptchaResult> {
  const body = new URLSearchParams({ secret: options.secretKey, response: token })
  if (ip) body.set('remoteip', ip)
  try {
    const response = await (options.fetch ?? fetch)(VERIFY_URLS[options.provider], {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return { success: false }
    const data = (await response.json()) as { success?: unknown; score?: unknown }
    const score = typeof data.score === 'number' ? data.score : undefined
    return { success: data.success === true, score }
  } catch {
    return { success: false }
  }
}

/** True when the result passes, including the reCAPTCHA v3 score when there is one. */
export function passes(options: CaptchaOptions, result: CaptchaResult): boolean {
  if (!result.success) return false
  if (options.provider !== 'google-recaptcha') return true
  if (result.score === undefined) return options.minScore === undefined
  return Number.isFinite(result.score) && result.score >= (options.minScore ?? 0.5)
}

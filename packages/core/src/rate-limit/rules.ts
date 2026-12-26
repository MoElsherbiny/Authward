import { pathMatches } from '../http/path-match'
import type { PathRule, RateLimitRule } from './types'

export { pathMatches }

/** Paths that guess or spend secrets get 3 tries per 10 seconds by default. */
export const STRICT_RULE: RateLimitRule = { window: 10, max: 3 }

/** The built-in strict paths. Custom and plugin rules win over these. */
export const STRICT_PATHS: readonly string[] = [
  '/sign-in/*',
  '/sign-up/*',
  '/request-password-reset',
  '/reset-password',
  '/send-verification-email',
  '/change-password',
  '/confirm-password',
  '/change-email',
  '/delete-user',
  '/delete-user/cancel',
  '/revoke-session',
  '/revoke-other-sessions',
]

/** Finds the rule for a path: the first match, else the default. */
export function ruleFor(
  rules: readonly PathRule[],
  defaultRule: RateLimitRule,
  path: string,
): RateLimitRule | false {
  return rules.find((entry) => pathMatches(entry.path, path))?.rule ?? defaultRule
}

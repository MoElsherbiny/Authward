import {
  AuthwardError,
  type BeforeHook,
  getCurrentSession,
  type PluginHook,
  pathMatches,
  steppedUpWithin,
} from '@authward/core'
import { pluginError } from '../shared/errors'
import { type AnyUser, twoFactorOn } from './delivery'
import type { ResolvedStepUp } from './types'

const noHeaders = (): void => undefined

const matchesAny = (patterns: readonly string[], path: string): boolean =>
  patterns.some((pattern) => pathMatches(pattern, path))

/**
 * Checks that every listed path protects something. A typo would otherwise leave a route open
 * with no sign of it.
 * @throws AuthwardError INVALID_OPTIONS
 */
export function checkStepUpPaths(stepUp: ResolvedStepUp, known: readonly string[]): void {
  for (const pattern of [...(stepUp.paths ?? []), ...stepUp.extraPaths])
    if (!known.some((path) => pathMatches(pattern, path)))
      throw new AuthwardError('INVALID_OPTIONS', {
        message: `twoFactor: stepUp lists "${pattern}", which matches no endpoint.`,
      })
}

/**
 * A before hook that refuses endpoints marked `stepUp`, or the routes the options list, with
 * `STEP_UP_REQUIRED` until the user has passed a second factor in this session recently. A
 * passkey step-up counts too. Users without two-factor and calls with no session pass through;
 * the route handles those.
 */
export function stepUpGuard(stepUp: ResolvedStepUp): PluginHook<BeforeHook> {
  return {
    matcher: (ctx) =>
      (stepUp.paths ? matchesAny(stepUp.paths, ctx.path) : ctx.config.stepUp === true) ||
      matchesAny(stepUp.extraPaths, ctx.path),
    async handler(ctx) {
      const cookies = { ...ctx, setHeader: noHeaders }
      const current = await getCurrentSession(cookies, {
        disableCookieCache: true,
        disableRefresh: true,
      })
      if (!current) return undefined
      const user = await ctx.context.store.findOne<AnyUser>('user', [
        { field: 'id', value: current.user.id },
      ])
      if (!user || !twoFactorOn(user)) return undefined
      if (await steppedUpWithin(ctx, current.session.id, stepUp.maxAge)) return undefined
      throw pluginError('STEP_UP_REQUIRED')
    },
  }
}

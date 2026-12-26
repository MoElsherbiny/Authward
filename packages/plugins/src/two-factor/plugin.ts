import type { AuthPlugin } from '@authward/core'
import { PLUGIN_ERROR_CODES } from '../shared/errors'
import { deliverCode, twoFactorOn as enabled } from './delivery'
import { twoFactorSchema } from './schema'
import { resolveTwoFactor, SECRET_COLUMN, signInMethods } from './service'
import { setupEndpoints, type TwoFactorSetupEndpoints } from './setup-endpoints'
import { stepUpEndpoints, type TwoFactorStepUpEndpoints } from './step-up'
import { checkStepUpPaths, stepUpGuard } from './step-up-guard'
import type { TwoFactorOptions } from './types'
import { type TwoFactorVerifyEndpoints, verifyEndpoints } from './verify-endpoints'

/** Every two-factor endpoint. */
export type TwoFactorEndpoints = TwoFactorSetupEndpoints &
  TwoFactorVerifyEndpoints &
  TwoFactorStepUpEndpoints

/** What `twoFactor` adds to the user. */
export type TwoFactorFields = {
  readonly user: { twoFactorEnabled: boolean | null }
}

/**
 * Two-factor sign-in with an authenticator app (TOTP, RFC 6238), email or text message
 * codes and one-time backup codes. Users who turned it on get a challenge after their
 * password instead of a session, and other plugins such as risk checks can ask for the same
 * challenge. With `stepUp`, sensitive routes ask for the second factor again.
 * @example
 * twoFactor({
 *   otp: { sendCode: ({ email, code }) => sendEmail(email, code) },
 *   stepUp: true,
 * })
 */
export function twoFactor(
  options: TwoFactorOptions = {},
): AuthPlugin<TwoFactorEndpoints, TwoFactorFields> {
  const settings = resolveTwoFactor(options)
  return {
    id: 'two-factor',
    publicInfo: { stepUp: settings.stepUp !== null, method: settings.method },
    schema: twoFactorSchema,
    sealed: [SECRET_COLUMN],
    keyed: [
      {
        model: 'twoFactor',
        field: 'backupCodes',
        note: 'Backup codes made before the rotation stop working. Those users must make new ones.',
      },
    ],
    credentials: { models: ['twoFactor'], userFields: { twoFactorEnabled: false } },
    endpoints: {
      ...setupEndpoints(settings),
      ...verifyEndpoints(settings),
      ...stepUpEndpoints(settings),
    },
    $ERROR_CODES: PLUGIN_ERROR_CODES,
    rateLimit: [{ path: '/two-factor/*', window: 10, max: 3 }],
    signIn: {
      assess: (attempt) =>
        enabled(attempt.user) &&
        attempt.facts.trustedDevice !== true &&
        attempt.facts.multiFactor !== true
          ? { action: 'challenge', reason: 'two-factor' }
          : undefined,
      challengeMethods: async (user, ctx, firstMethod) =>
        (await signInMethods(ctx.context, settings, user, firstMethod)).methods,
      challengesAnyone: settings.sendCode !== undefined,
      // A code that can't go out must not stop the sign-in: other methods may still work.
      onChallenge: (attempt, ctx) =>
        ctx.context.background('twoFactor sendCode', () =>
          deliverCode(ctx, settings, attempt.user, attempt.methods[0]),
        ),
    },
    ...(settings.stepUp ? { hooks: { before: [stepUpGuard(settings.stepUp)] } } : {}),
    validate: (_resolved, paths) => {
      if (settings.stepUp) checkStepUpPaths(settings.stepUp, paths)
    },
    async onEvent(event, context) {
      if (!context || event.type !== 'user.deleted' || !event.userId) return
      await context.store.deleteMany('twoFactor', [{ field: 'userId', value: event.userId }])
    },
  }
}

import type { AuthEvent, AuthPlugin } from '@authward/core'
import { emitEvent } from '@authward/core'
import { type TrustedDevicesEndpoints, trustedDevicesEndpoints } from './endpoints'
import { trustedDeviceSchema } from './schema'
import {
  currentDevice,
  deleteDevicesOf,
  resolveTrustedDevices,
  touchDevice,
  trustDevice,
} from './service'
import type { TrustedDevicesOptions } from './types'

/** Events after which every trusted device of the user is forgotten. */
const FORGET_ON = new Set([
  'password.changed',
  'password.reset',
  'email.changed',
  'phone-number.verified',
  'two-factor.enabled',
  'two-factor.disabled',
  'user.deleted',
])

/** Signing out everywhere, or everywhere else, is what people do after losing a device. */
const signedOutEverywhere = (event: AuthEvent): boolean =>
  event.type === 'session.revoked' &&
  (event.detail?.scope === 'all' || event.detail?.scope === 'others')

/**
 * Remembers devices that passed a two-factor challenge, so the next sign-in from the same
 * browser skips it. The device keeps a signed httpOnly cookie and a row in `trustedDevice`;
 * both expire after `days`. A new password, email or second factor ends the trust of every
 * device, and so does signing out of all sessions.
 * @example
 * plugins: [trustedDevices({ days: 30 }), twoFactor({ ... })]
 */
export function trustedDevices(
  options: TrustedDevicesOptions = {},
): AuthPlugin<TrustedDevicesEndpoints> {
  const settings = resolveTrustedDevices(options)
  return {
    id: 'trusted-devices',
    publicInfo: { days: settings.days },
    schema: trustedDeviceSchema,
    credentials: { models: ['trustedDevice'] },
    endpoints: trustedDevicesEndpoints,
    signIn: {
      async inspect(attempt, ctx) {
        const device = await currentDevice(ctx, attempt.user)
        if (!device) return
        attempt.facts.trustedDevice = true
        attempt.facts.trustedDeviceId = device.id
      },
      async onSuccess(success, ctx) {
        const known = await currentDevice(ctx, success.user)
        if (known) return touchDevice(ctx.context, known.id)
        if (success.facts.trustDevice !== true || !success.challengePassed) return
        const row = await trustDevice(ctx, settings, success.user, {
          ipAddress: success.ipAddress,
          userAgent: success.userAgent,
        })
        if (row)
          await emitEvent(ctx, {
            type: 'trusted-device.added',
            userId: success.user.id,
            detail: { deviceId: row.id },
          })
      },
    },
    async onEvent(event, context) {
      if (!context || !event.userId) return
      if (FORGET_ON.has(event.type) || signedOutEverywhere(event))
        await deleteDevicesOf(context, event.userId)
    },
  }
}

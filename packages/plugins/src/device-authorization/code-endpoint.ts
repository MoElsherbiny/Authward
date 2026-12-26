import {
  authOrigin,
  createEndpoint,
  type Endpoint,
  emitEvent,
  type StandardSchemaV1,
  sessionMeta,
} from '@authward/core'
import { z } from 'zod'
import {
  hashDeviceCode,
  hashUserCode,
  newDeviceCode,
  newUserCode,
  normalizeUserCode,
} from './codes'
import { deviceError, deviceJson, isForm, readFields } from './oauth'
import { DEVICE_MODEL } from './schema'
import type { DeviceAuthorizationSettings } from './settings'

/** The body is read by hand, so every mistake gets an RFC 6749 error. */
const anyBody: z.ZodUnknown = z.unknown()

/** `POST /device/code`: a device asks for a device code and a user code. */
export type DeviceCodeEndpoint = Endpoint<
  '/device/code',
  'POST',
  StandardSchemaV1<unknown>,
  undefined,
  Response
>

/** How long an expired request is kept in milliseconds, so its device hears it expired. */
const KEEP_EXPIRED = 3_600_000

/** Where the user types the code, as a full URL. */
function verificationURL(ctx: Parameters<typeof authOrigin>[0], uri: string): URL {
  return uri.startsWith('/') ? new URL(uri, authOrigin(ctx)) : new URL(uri)
}

/** Builds `POST /device/code`, where a device asks for a device code and a user code (RFC 8628). */
export function deviceCodeEndpoint(settings: DeviceAuthorizationSettings): DeviceCodeEndpoint {
  return createEndpoint(
    '/device/code',
    { method: 'POST', body: anyBody, cors: true, oauthErrors: true },
    async (ctx): Promise<Response> => {
      if (ctx.request && !isForm(ctx.headers)) return deviceError('invalid_request')
      const fields = readFields(ctx.body, ['client_id', 'scope'])
      if (!fields) return deviceError('invalid_request')
      const clientId = fields.client_id
      const client = clientId === undefined ? undefined : settings.clients.get(clientId)
      if (!clientId || !client) return deviceError('invalid_client')
      const deviceCode = newDeviceCode()
      const userCode = newUserCode()
      const now = ctx.context.now().getTime()
      // Requests nobody finished would pile up, as anyone may start one.
      await ctx.context.store.deleteMany(DEVICE_MODEL, [
        { field: 'expiresAt', value: new Date(now - KEEP_EXPIRED), operator: 'lt' },
      ])
      await ctx.context.store.create(DEVICE_MODEL, {
        deviceCodeHash: await hashDeviceCode(deviceCode),
        userCodeHash: await hashUserCode(ctx.context, normalizeUserCode(userCode) ?? ''),
        clientId,
        ...sessionMeta(ctx),
        status: 'pending',
        interval: settings.interval,
        expiresAt: new Date(now + settings.expiresIn * 1000),
      })
      await emitEvent(ctx, { type: 'device.code-issued', userId: null, detail: { clientId } })
      const uri = verificationURL(ctx, settings.verificationURI)
      const complete = new URL(uri)
      complete.searchParams.set('user_code', userCode)
      return deviceJson({
        device_code: deviceCode,
        user_code: userCode,
        verification_uri: uri.toString(),
        verification_uri_complete: complete.toString(),
        expires_in: settings.expiresIn,
        interval: settings.interval,
      })
    },
  )
}

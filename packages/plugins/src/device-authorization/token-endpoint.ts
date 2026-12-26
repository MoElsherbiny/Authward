import {
  type AuthContext,
  completeSignIn,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  isAuthwardError,
  type StandardSchemaV1,
  type User,
} from '@authward/core'
import { z } from 'zod'
import { isBanned } from '../admin/ban'
import { hashDeviceCode } from './codes'
import { DEVICE_GRANT, deviceError, deviceJson, isForm, readFields } from './oauth'
import { DEVICE_MODEL, type DeviceRow } from './schema'
import type { DeviceAuthorizationSettings } from './settings'

const anyBody: z.ZodUnknown = z.unknown()

/** `POST /device/token`: the device polls until the user approves or turns it down. */
export type DeviceTokenEndpoint = Endpoint<
  '/device/token',
  'POST',
  StandardSchemaV1<unknown>,
  undefined,
  Response
>

const MAX_INTERVAL = 60

/** Deletes the row, and is true only for the one request whose delete removed it. */
async function claim(context: AuthContext, id: string): Promise<boolean> {
  return (await context.store.deleteMany(DEVICE_MODEL, [{ field: 'id', value: id }])) > 0
}

/** Answers a poll that came too soon with slow_down, and waits longer next time (RFC 8628 3.5). */
async function tooSoon(context: AuthContext, row: DeviceRow, now: number): Promise<boolean> {
  const last = row.lastPolledAt?.getTime()
  const early = last !== undefined && now - last < row.interval * 1000
  const interval = early ? Math.min(row.interval + 5, MAX_INTERVAL) : row.interval
  await context.store.update(DEVICE_MODEL, [{ field: 'id', value: row.id }], {
    lastPolledAt: new Date(now),
    interval,
  })
  return early
}

const cookieToken = (header: string): string | null => {
  const [pair] = header.split(';')
  const eq = pair?.indexOf('=') ?? -1
  return eq > 0 ? decodeURIComponent(pair?.slice(eq + 1) ?? '') : null
}

/** A session for the approved user, routed through core's sign-in gates and returned as Bearer. */
async function issue(ctx: EndpointContext, row: DeviceRow): Promise<Response> {
  const { context } = ctx
  const user = await context.store.findOne<User & Record<string, unknown>>('user', [
    { field: 'id', value: row.userId ?? '' },
  ])
  if (!user || isBanned(user, context.now().getTime())) return deviceError('access_denied')
  // An approval from a session that was ended since, as after a theft, no longer counts.
  const approver = row.sessionId ? await context.sessions.findById(row.sessionId) : null
  if (approver?.userId !== user.id) return deviceError('access_denied')
  let accessToken: string | null = null
  const capture: EndpointContext = {
    ...ctx,
    setHeader(name, value) {
      const lower = name.toLowerCase()
      if (lower === 'set-auth-token') accessToken = value
      else if (lower === 'set-cookie' && !accessToken) accessToken = cookieToken(value)
    },
  }
  let completed: Awaited<ReturnType<typeof completeSignIn>>
  try {
    // Device approval already occurred in an authenticated browser session, so MFA is satisfied.
    completed = await completeSignIn(capture, user, 'device-code', {
      clientId: row.clientId,
      multiFactor: true,
    })
  } catch (error) {
    if (isAuthwardError(error) && error.code === 'SIGN_IN_BLOCKED')
      return deviceError('access_denied')
    throw error
  }
  if ('challenge' in completed || !accessToken) return deviceError('access_denied')
  await emitEvent(ctx, {
    type: 'device.token-issued',
    userId: user.id,
    sessionId: completed.session.id,
    detail: { clientId: row.clientId, sourceSessionId: row.sessionId },
  })
  const expiresIn = Math.floor(
    (completed.session.expiresAt.getTime() - context.now().getTime()) / 1000,
  )
  return deviceJson({ access_token: accessToken, token_type: 'Bearer', expires_in: expiresIn })
}

type Poll = { readonly deviceCode: string; readonly clientId: string }

/** Reads a poll, or gives the error to answer with. */
function readPoll(ctx: EndpointContext, settings: DeviceAuthorizationSettings): Poll | Response {
  if (ctx.request && !isForm(ctx.headers)) return deviceError('invalid_request')
  const fields = readFields(ctx.body, ['grant_type', 'device_code', 'client_id'])
  if (!fields?.grant_type || !fields.device_code || !fields.client_id)
    return deviceError('invalid_request')
  if (fields.grant_type !== DEVICE_GRANT) return deviceError('unsupported_grant_type')
  if (!settings.clients.has(fields.client_id)) return deviceError('invalid_client')
  return { deviceCode: fields.device_code, clientId: fields.client_id }
}

/** Answers a poll for a code that is still known. */
async function answer(ctx: EndpointContext, row: DeviceRow): Promise<Response> {
  const now = ctx.context.now().getTime()
  if (row.expiresAt.getTime() <= now) {
    await claim(ctx.context, row.id)
    return deviceError('expired_token')
  }
  if (row.status === 'pending') {
    if (!(await tooSoon(ctx.context, row, now))) return deviceError('authorization_pending')
    return deviceError('slow_down', { interval: Math.min(row.interval + 5, MAX_INTERVAL) })
  }
  if (!(await claim(ctx.context, row.id))) return deviceError('invalid_grant')
  return row.status === 'approved' ? issue(ctx, row) : deviceError('access_denied')
}

/** Builds `POST /device/token`, which the device polls until the user approves or turns it down. */
export function deviceTokenEndpoint(settings: DeviceAuthorizationSettings): DeviceTokenEndpoint {
  return createEndpoint(
    '/device/token',
    { method: 'POST', body: anyBody, cors: true, oauthErrors: true },
    async (ctx): Promise<Response> => {
      const poll = readPoll(ctx, settings)
      if (poll instanceof Response) return poll
      const row = await ctx.context.store.findOne<DeviceRow>(DEVICE_MODEL, [
        { field: 'deviceCodeHash', value: await hashDeviceCode(poll.deviceCode) },
      ])
      // A code issued to another client is treated as unknown, so it can't be probed.
      if (!row || row.clientId !== poll.clientId) return deviceError('invalid_grant')
      return answer(ctx, row)
    },
  )
}

import {
  AuthwardError,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  requireRecentIdentity,
  requireSession,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { impersonationOf } from '../admin/service'
import { normalizeUserCode, userCodeHashes } from './codes'
import { DEVICE_MODEL, type DeviceRow } from './schema'
import type { DeviceAuthorizationSettings } from './settings'

/** The user code as the user typed it, such as `WDJB-MJHT`. */
export interface UserCodeBody {
  readonly userCode: string
}

/** Query for `GET /device`. */
export interface UserCodeQuery {
  readonly user_code: string
}

const codeBody: StandardSchemaV1<UserCodeBody> = z.object({ userCode: z.string().min(1).max(32) })
const codeQuery: StandardSchemaV1<UserCodeQuery> = z.object({
  user_code: z.string().min(1).max(32),
})

/** What the approval page shows before the user decides. */
export interface DeviceRequest {
  readonly clientId: string
  readonly clientName: string
  /** When the device asked for the code. */
  readonly requestedAt: Date
  /** The IP address the device asked from, or `null` when it is not known. */
  readonly ipAddress: string | null
  /** The program that asked, as it calls itself, or `null`. */
  readonly userAgent: string | null
  readonly expiresAt: Date
}

/** The routes the signed-in user calls from your approval page. */
export type DeviceUserEndpoints = {
  readonly deviceVerify: Endpoint<'/device', 'GET', undefined, typeof codeQuery, DeviceRequest>
  readonly deviceApprove: Endpoint<
    '/device/approve',
    'POST',
    typeof codeBody,
    undefined,
    { status: true }
  >
  readonly deviceDeny: Endpoint<
    '/device/deny',
    'POST',
    typeof codeBody,
    undefined,
    { status: true }
  >
}

const unknownCode = (): AuthwardError =>
  new AuthwardError('INVALID_TOKEN', { message: 'This code is wrong or has expired.' })

/** The signed-in user, who may not be an admin acting as someone else. */
async function signedIn(ctx: EndpointContext) {
  const { session, user } = await requireSession(ctx)
  if (ctx.context.schema.impersonation && (await impersonationOf(ctx.context, session.id)))
    throw new AuthwardError('FORBIDDEN', {
      status: 403,
      message: 'A session started by an admin cannot approve a device.',
    })
  return { session, user }
}

/** The pending, unexpired sign-in for a typed code. */
async function pending(ctx: EndpointContext, typed: string): Promise<DeviceRow> {
  const code = normalizeUserCode(typed)
  if (!code) throw unknownCode()
  const row = await ctx.context.store.findOne<DeviceRow>(DEVICE_MODEL, [
    { field: 'userCodeHash', value: await userCodeHashes(ctx.context, code), operator: 'in' },
  ])
  const live = row && row.expiresAt.getTime() > ctx.context.now().getTime()
  if (!row || !live || row.status !== 'pending') throw unknownCode()
  return row
}

/** Moves a pending sign-in on. Only the first decision counts, even when two race. */
async function decide(
  ctx: EndpointContext,
  settings: DeviceAuthorizationSettings,
  typed: string,
  approve: boolean,
) {
  const { session, user } = await signedIn(ctx)
  if (approve && settings.requireRecentSignIn) await requireRecentIdentity(ctx, { session, user })
  const row = await pending(ctx, typed)
  const changed = await ctx.context.store.updateMany(
    DEVICE_MODEL,
    [
      { field: 'id', value: row.id },
      { field: 'status', value: 'pending' },
    ],
    approve ? { status: 'approved', userId: user.id, sessionId: session.id } : { status: 'denied' },
  )
  if (changed === 0) throw unknownCode()
  await emitEvent(ctx, {
    type: approve ? 'device.approved' : 'device.denied',
    userId: user.id,
    sessionId: session.id,
    detail: { clientId: row.clientId },
  })
  return { status: true as const }
}

/** Builds the approval page's routes. */
export function deviceUserEndpoints(settings: DeviceAuthorizationSettings): DeviceUserEndpoints {
  return {
    /**
     * Reads a pending device sign-in request by its user code, for the signed-in user's approval
     * page.
     */
    deviceVerify: createEndpoint(
      '/device',
      { method: 'GET', query: codeQuery },
      async (ctx): Promise<DeviceRequest> => {
        await signedIn(ctx)
        const row = await pending(ctx, ctx.query.user_code)
        const client = settings.clients.get(row.clientId)
        if (!client) throw unknownCode()
        ctx.setHeader('cache-control', 'no-store')
        return {
          clientId: row.clientId,
          clientName: client.name,
          requestedAt: row.createdAt,
          ipAddress: row.ipAddress,
          userAgent: row.userAgent,
          expiresAt: row.expiresAt,
        }
      },
    ),
    /** Approves a device sign-in request for the signed-in user. */
    deviceApprove: createEndpoint(
      '/device/approve',
      { method: 'POST', stepUp: true, body: codeBody },
      (ctx) => decide(ctx, settings, ctx.body.userCode, true),
    ),
    /** Denies a device sign-in request. */
    deviceDeny: createEndpoint(
      '/device/deny',
      { method: 'POST', blockImpersonation: true, body: codeBody },
      (ctx) => decide(ctx, settings, ctx.body.userCode, false),
    ),
  }
}

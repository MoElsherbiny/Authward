import {
  AuthwardError,
  createEndpoint,
  type Endpoint,
  emitEvent,
  requireSession,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { clearDeviceCookie } from './cookie'
import { currentDevice, deleteDevice, deleteDevicesOf, liveDevicesOf, toPublic } from './service'
import type { TrustedDevice } from './types'

/** Body for `POST /trusted-devices/revoke`. */
export interface RevokeDeviceBody {
  readonly id: string
}

const revokeBody: StandardSchemaV1<RevokeDeviceBody> = z.object({
  id: z.string().min(1).max(255),
})

type Status = { status: boolean }

/** The trusted devices endpoints. */
export type TrustedDevicesEndpoints = {
  readonly listTrustedDevices: Endpoint<
    '/trusted-devices/list',
    'GET',
    undefined,
    undefined,
    { devices: TrustedDevice[] }
  >
  readonly revokeTrustedDevice: Endpoint<
    '/trusted-devices/revoke',
    'POST',
    typeof revokeBody,
    undefined,
    Status
  >
  readonly revokeTrustedDevices: Endpoint<
    '/trusted-devices/revoke-all',
    'POST',
    undefined,
    undefined,
    Status
  >
}

/** Lists the devices that skip the second step. */
const listTrustedDevices: TrustedDevicesEndpoints['listTrustedDevices'] = createEndpoint(
  '/trusted-devices/list',
  { method: 'GET' },
  async (ctx): Promise<{ devices: TrustedDevice[] }> => {
    const { user } = await requireSession(ctx)
    const current = await currentDevice(ctx, user)
    const rows = await liveDevicesOf(ctx.context, user)
    return { devices: rows.map((row) => toPublic(row, current?.id ?? null)) }
  },
)

/** Stops trusting one device. */
const revokeTrustedDevice: TrustedDevicesEndpoints['revokeTrustedDevice'] = createEndpoint(
  '/trusted-devices/revoke',
  { method: 'POST', blockImpersonation: true, body: revokeBody },
  async (ctx): Promise<Status> => {
    const { user } = await requireSession(ctx)
    const rows = await liveDevicesOf(ctx.context, user)
    const target = rows.find((row) => row.id === ctx.body.id)
    if (!target) throw new AuthwardError('NOT_FOUND')
    const current = await currentDevice(ctx, user)
    await deleteDevice(ctx.context, target.id)
    if (current?.id === target.id) clearDeviceCookie(ctx)
    await emitEvent(ctx, {
      type: 'trusted-device.revoked',
      userId: user.id,
      detail: { deviceId: target.id },
    })
    return { status: true }
  },
)

/** Stops trusting every device. */
const revokeTrustedDevices: TrustedDevicesEndpoints['revokeTrustedDevices'] = createEndpoint(
  '/trusted-devices/revoke-all',
  { method: 'POST', blockImpersonation: true },
  async (ctx): Promise<Status> => {
    const { user } = await requireSession(ctx)
    const count = await deleteDevicesOf(ctx.context, user.id)
    clearDeviceCookie(ctx)
    await emitEvent(ctx, {
      type: 'trusted-device.revoked',
      userId: user.id,
      detail: { scope: 'all', count },
    })
    return { status: true }
  },
)

/** Every trusted devices endpoint. */
export const trustedDevicesEndpoints: TrustedDevicesEndpoints = {
  listTrustedDevices,
  revokeTrustedDevice,
  revokeTrustedDevices,
}
